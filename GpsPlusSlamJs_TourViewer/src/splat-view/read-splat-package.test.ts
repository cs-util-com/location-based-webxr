/**
 * Why these tests matter: a splat package is a file a person picks, so
 * everything in it is untrusted. A viewer relies on this reader alone to
 * say what is wrong in one plain sentence, and on one bad stretch not
 * taking the good ones with it.
 */
import {
  ArchiveLimitError,
  DEFAULT_ARCHIVE_LIMITS,
  packFilesAsZip,
} from "gps-plus-slam-app-framework/storage";
import { describe, expect, it, vi } from "vitest";

import {
  plyOf,
  SPLAT_PROPERTIES,
  type TinySplat,
  tinyPackage,
} from "../checks/splat-view/tiny-package.js";
import {
  readSplatPackage,
  type SplatPackageRead,
} from "./read-splat-package.js";
import type { PackageManifest } from "./splat-package-format.js";

const splatAt = (x: number, y: number, z: number): TinySplat => ({
  position: [x, y, z],
  colour: [1, 0, 0],
  radiusM: 0.1,
});
const PLY_A = plyOf([splatAt(1, 2, 3), splatAt(2, 3, 4)]);
const PLY_B = plyOf([splatAt(-5, 0, 7)]);

type Opened = Extract<SplatPackageRead, { kind: "read" }>;

async function opened(file: Blob): Promise<Opened> {
  const read = await readSplatPackage(file);
  if (read.kind === "refused") throw new Error(read.refusal.sentence);
  return read;
}

async function refusalOf(file: Blob) {
  const read = await readSplatPackage(file);
  if (read.kind !== "refused") throw new Error("the file was accepted");
  return read.refusal;
}

const goodManifest = async (): Promise<PackageManifest> =>
  (await opened(await tinyPackage([PLY_A, PLY_B]))).manifest;

/** A zip holding `manifest` as written, and the PLYs at their paths. */
const zipOf = (
  manifest: unknown,
  plys: Record<string, ArrayBuffer> = {
    "stretches/01.ply": PLY_A,
    "stretches/02.ply": PLY_B,
  },
): Promise<Blob> =>
  packFilesAsZip([
    {
      path: "splat-package.json",
      data: typeof manifest === "string" ? manifest : JSON.stringify(manifest),
    },
    ...Object.entries(plys).map(([path, ply]) => ({
      path,
      data: new Uint8Array(ply),
    })),
  ]);

describe("reading a package the trainer page saved", () => {
  // Why: the writer and the reader are two modules; this is the one test
  // that passes a real saved file from one to the other.
  it("returns the manifest, and each stretch's PLY byte for byte", async () => {
    const pkg = await opened(await tinyPackage([PLY_A, PLY_B]));
    expect(pkg.manifest).toMatchObject({
      format: "splat-package",
      version: 0,
      trainer: "gpu",
      placeholder: false,
    });
    expect(pkg.manifest.stretches.map((s) => [s.number, s.fromM])).toEqual([
      [1, 0],
      [2, 30],
    ]);
    const second = await pkg.readStretch(2);
    if (second.kind === "refused") throw new Error(second.refusal.sentence);
    expect(new Uint8Array(second.bytes)).toEqual(new Uint8Array(PLY_B));
    expect(second.splats).toBe(1);
    expect(second.bounds).toEqual({ min: [-5, 0, 7], max: [-5, 0, 7] });
  });

  // Why: a package holds up to hundreds of MB; opening it must not inflate
  // a single stretch, only the manifest.
  it("reads no stretch's bytes until it is asked for", async () => {
    const big = plyOf(Array.from({ length: 20_000 }, () => splatAt(1, 1, 1)));
    const file = await tinyPackage([big]);
    const slice = vi.spyOn(file, "slice");
    const pkg = await opened(file);
    const bytes = slice.mock.calls.reduce(
      (sum, [from = 0, to = file.size]) => sum + (to - from),
      0,
    );
    expect(slice).toHaveBeenCalled();
    expect(bytes).toBeLessThan(big.byteLength / 4);
    expect((await pkg.readStretch(1)).kind).toBe("read");
  });

  // Why: the trainer lists a stretch it could not train, with no splat; a
  // viewer still shows the others.
  it("keeps the other stretches when one has no splat", async () => {
    const pkg = await opened(await tinyPackage([null, PLY_B]));
    const first = await pkg.readStretch(1);
    expect(first).toMatchObject({
      kind: "refused",
      refusal: { kind: "stretch-missing" },
    });
    expect((await pkg.readStretch(2)).kind).toBe("read");
  });
});

describe("refusing a file whole", () => {
  it("refuses a file that is no zip", async () => {
    expect((await refusalOf(new Blob(["hello"]))).kind).toBe("not-a-zip");
    expect((await refusalOf(new Blob([]))).kind).toBe("not-a-zip");
  });

  it("refuses a zip without the manifest", async () => {
    const zip = await packFilesAsZip([{ path: "a.txt", data: "a" }]);
    expect((await refusalOf(zip)).kind).toBe("no-manifest");
  });

  // Why: a page that trusts one field it did not check shows "undefined m"
  // or throws while it draws. Every field is broken once here, and the
  // refusal names the field.
  it.each<
    [string, (m: Record<string, unknown>, s: Record<string, unknown>) => void]
  >([
    ["format", (m) => (m.format = "other")],
    ["version", (m) => (m.version = "0")],
    ["version", (m) => (m.version = -1)],
    ["version", (m) => delete m.version],
    ["trainer", (m) => (m.trainer = 7)],
    ["placeholder", (m) => (m.placeholder = "no")],
    ["note", (m) => (m.note = 3)],
    ["walk", (m) => (m.walk = "far")],
    ["walk.photos", (m) => (m.walk = { ...WALK, photos: -1 })],
    ["walk.lengthM", (m) => (m.walk = { ...WALK, lengthM: null })],
    ["walk.photoWidth", (m) => (m.walk = { ...WALK, photoWidth: 1.5 })],
    ["walk.photoHeight", (m) => (m.walk = { ...WALK, photoHeight: "9" })],
    ["stretches", (m) => (m.stretches = {})],
    ["stretches[0]", (m) => (m.stretches = [null])],
    ["stretches[0].number", (_, s) => (s.number = 0)],
    ["stretches[0].number", (_, s) => (s.number = 1.5)],
    ["stretches[1].number", (_, s) => (s.number = 2)],
    ["stretches[0].fromM", (_, s) => (s.fromM = "0")],
    ["stretches[0].toM", (_, s) => (s.toM = -3)],
    ["stretches[0].photos", (_, s) => (s.photos = 2.5)],
    ["stretches[0].attempts", (_, s) => (s.attempts = 0)],
    ["stretches[0].verdict", (_, s) => (s.verdict = "superb")],
    ["stretches[0].marked", (_, s) => (s.marked = 1)],
    ["stretches[0].reasons", (_, s) => (s.reasons = ["a", 2])],
    ["stretches[0].atCameraDb", (_, s) => (s.atCameraDb = "25")],
    ["stretches[0].heldOutDb", (_, s) => delete s.heldOutDb],
    ["stretches[0].splat", (_, s) => (s.splat = 1)],
  ])("refuses a manifest with a wrong %s", async (field, damage) => {
    const manifest = structuredClone(await goodManifest()) as unknown as Record<
      string,
      unknown
    >;
    damage(manifest, (manifest.stretches as Record<string, unknown>[])[0]!);
    expect(await refusalOf(await zipOf(manifest))).toMatchObject({
      kind: "bad-manifest",
      field,
    });
  });
  const WALK = { photos: 9, lengthM: 60, photoWidth: 640, photoHeight: 480 };

  it("accepts a walk, a note, and a stretch nobody judged", async () => {
    const manifest = await goodManifest();
    const pkg = await opened(
      await zipOf({
        ...manifest,
        walk: WALK,
        note: "n",
        stretches: manifest.stretches.map((s) => ({
          ...s,
          verdict: null,
          atCameraDb: null,
          heldOutDb: null,
        })),
      }),
    );
    expect(pkg.manifest.walk).toEqual(WALK);
    expect(pkg.manifest.stretches[0]?.verdict).toBeNull();
  });

  it("refuses a manifest that is no JSON, or no object", async () => {
    expect((await refusalOf(await zipOf("{ nope"))).kind).toBe("bad-manifest");
    expect((await refusalOf(await zipOf("null"))).kind).toBe("bad-manifest");
    expect((await refusalOf(await zipOf("[]"))).kind).toBe("bad-manifest");
  });

  // Why: a later version may change any field, so the version is judged
  // before the rest: the person needs "update", not "damaged".
  it("refuses a newer version as newer, whatever else it holds", async () => {
    expect(
      (await refusalOf(await zipOf({ format: "splat-package", version: 1 })))
        .kind,
    ).toBe("newer-version");
  });

  it("refuses a practice file, by its flag or by its trainer", async () => {
    expect((await refusalOf(await tinyPackage([null], "practice"))).kind).toBe(
      "practice",
    );
    const manifest = await goodManifest();
    for (const change of [
      { placeholder: true },
      { trainer: "practice" },
      { trainer: "cpu" },
    ]) {
      expect(
        (await refusalOf(await zipOf({ ...manifest, ...change }))).kind,
      ).toBe("practice");
    }
  });

  it("refuses a package without any splat", async () => {
    expect((await refusalOf(await tinyPackage([]))).kind).toBe("no-splat");
    expect((await refusalOf(await tinyPackage([null, null]))).kind).toBe(
      "no-splat",
    );
    // Listed, but not one of the files is in the zip.
    expect((await refusalOf(await zipOf(await goodManifest(), {}))).kind).toBe(
      "no-splat",
    );
  });

  // Why: the caps are what keeps a crafted zip from filling the page's
  // memory; hitting one is told apart from a damaged file.
  it("refuses a zip past a cap of the archive limits", async () => {
    const manifest = JSON.stringify(await goodManifest());
    const padded = manifest.padEnd(
      DEFAULT_ARCHIVE_LIMITS.maxTextEntryBytes + 1,
      " ",
    );
    const refusal = await refusalOf(await zipOf(padded));
    expect(refusal.kind).toBe("too-large");
    expect(refusal.sentence).toBe(
      new ArchiveLimitError(
        "entry-bytes",
        DEFAULT_ARCHIVE_LIMITS.maxTextEntryBytes,
      ).message,
    );
  });

  // Why: a file moved or changed on disk after it was picked fails to read;
  // "not a zip" would send the person looking for the wrong fault.
  it("says so when the file itself cannot be read", async () => {
    const file = await tinyPackage([PLY_A]);
    vi.spyOn(file, "slice").mockImplementation(() => {
      throw new DOMException("gone", "NotReadableError");
    });
    expect((await refusalOf(file)).kind).toBe("unreadable");
  });
});

describe("refusing one stretch only", () => {
  const only = async (
    change: Partial<PackageManifest["stretches"][number]>,
    plys?: Record<string, ArrayBuffer>,
  ) => {
    const manifest = await goodManifest();
    const [first, second] = manifest.stretches;
    const pkg = await opened(
      await zipOf(
        { ...manifest, stretches: [{ ...first, ...change }, second] },
        plys,
      ),
    );
    // Whatever is wrong with the first, the second still reads.
    expect((await pkg.readStretch(2)).kind).toBe("read");
    const read = await pkg.readStretch(1);
    if (read.kind !== "refused") throw new Error("the stretch was accepted");
    expect(read.refusal.sentence).toContain("Stretch 1");
    return read.refusal.kind;
  };

  it("refuses a stretch whose file is not in the zip", async () => {
    expect(await only({}, { "stretches/02.ply": PLY_B })).toBe(
      "stretch-missing",
    );
  });

  // Why: the path comes from the file; only the shape the writer uses is
  // followed, so a manifest cannot point a viewer at another entry.
  it.each([
    "splat-package.json",
    "stretches/a.ply",
    "stretches/../01.ply",
    "stretches/01.ply\n",
    "x/stretches/01.ply",
    "stretches/٠١.ply",
  ])("refuses a stretch whose path is %j", async (splat) => {
    expect(await only({ splat })).toBe("stretch-path");
  });

  it("refuses a stretch whose file is no splat", async () => {
    const at = (ply: ArrayBuffer) =>
      only({}, { "stretches/01.ply": ply, "stretches/02.ply": PLY_B });
    expect(await at(new TextEncoder().encode("no ply").buffer)).toBe(
      "stretch-unreadable",
    );
    expect(await at(PLY_A.slice(0, -4))).toBe("stretch-unreadable");
    expect(await at(plyOf([]))).toBe("stretch-unreadable");
    expect(await at(plyOf([splatAt(Number.NaN, 0, 0)]))).toBe(
      "stretch-unreadable",
    );
    // Points without a splat's size or turn.
    for (const missing of ["f_dc_1", "scale_2", "rot_0"]) {
      expect(
        await at(
          plyOf(
            [splatAt(1, 1, 1)],
            SPLAT_PROPERTIES.filter((name) => name !== missing),
          ),
        ),
      ).toBe("stretch-unreadable");
    }
  });

  // Why: asking for a stretch the package does not list is the caller's
  // mistake, not the file's; it must not read as a damaged file.
  it("throws for a number the manifest does not list", async () => {
    const pkg = await opened(await tinyPackage([PLY_A]));
    await expect(pkg.readStretch(9)).rejects.toThrow(RangeError);
  });
});
