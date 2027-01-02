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
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  plyOf,
  SPLAT_PROPERTIES,
  type TinySplat,
  tinyPackage,
} from "../checks/splat-view/tiny-package.js";
import {
  openSplatParts,
  readSplatPackage,
  type SplatPackageRead,
} from "./read-splat-package.js";
import { LINE as MEASURED } from "../test-support/measured-line.js";
import type { PackageManifest, WalkedLine } from "./splat-package-format.js";

const splatAt = (x: number, y: number, z: number): TinySplat => ({
  position: [x, y, z],
  colour: [1, 0, 0],
  radiusM: 0.1,
});
const PLY_A = plyOf([splatAt(1, 2, 3), splatAt(2, 3, 4)]);
const PLY_B = plyOf([splatAt(-5, 0, 7)]);

afterEach(() => {
  vi.restoreAllMocks();
});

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

/** `zip` with every `from` in it overwritten by `to`, of the same length:
 *  how a name gets into a zip twice, which no zip writer here allows. */
async function renamed(zip: Blob, from: string, to: string): Promise<Blob> {
  const bytes = new Uint8Array(await zip.arrayBuffer());
  const [old, next] = [from, to].map((s) => new TextEncoder().encode(s));
  let times = 0;
  for (let i = 0; i + old!.length <= bytes.length; i++) {
    if (!old!.every((b, k) => bytes[i + k] === b)) continue;
    bytes.set(next!, i);
    times++;
  }
  // The entry's own header and its line in the directory.
  expect(times).toBe(2);
  return new Blob([bytes]);
}

describe("reading a saved package", () => {
  // Why: the writer and the reader are two modules; this is the one test
  // that passes a real saved file from one to the other.
  it("returns the manifest, and each stretch's PLY byte for byte", async () => {
    const pkg = await opened(await tinyPackage([PLY_A, PLY_B]));
    expect(pkg.manifest).toMatchObject({
      format: "splat-package",
      version: 1,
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
    // What a tap on the picture can point at.
    expect(second.solid).toEqual([[-5, 0, 7]]);
  });

  // Optional training details must never strand a walk from another writer.
  it("opens old stretches and keeps only recognized training details beside a log", async () => {
    const m = await goodManifest();
    const old = m.stretches.map(({ version: _v, positions: _p, ...s }) => s);
    const legacy = await opened(await zipOf({ ...m, stretches: old }));
    expect(legacy.manifest.stretches).toEqual(old);
    const file = await zipOf(
      {
        ...m,
        stretches: [
          { ...old[0], version: "sharper", positions: "future" },
          { ...old[1], version: 3, positions: "corrected" },
        ],
      },
      {
        "stretches/01.ply": PLY_A,
        "stretches/02.ply": PLY_B,
        "run-log.txt": new TextEncoder().encode("log").buffer,
      },
    );
    expect((await opened(file)).manifest.stretches).toEqual([
      { ...old[0], version: "sharper" },
      { ...old[1], positions: "corrected" },
    ]);
  });

  // Why: the lines must come back as they were saved. They raise no version, so
  // that a page from before them opens the file and passes over them, and a
  // file from before them opens as it did.
  it("hands out the measured lines, and has none in a file without", async () => {
    const file = await tinyPackage([PLY_A, PLY_B], "gpu", null, {
      2: [MEASURED],
    });
    const { manifest } = await opened(file);
    expect(manifest.version).toBe(1);
    expect(manifest.stretches[1]?.measurements).toEqual([MEASURED]);
    expect(manifest.stretches[0]).not.toHaveProperty("measurements");
    const old = await goodManifest();
    const { measurements: _, ...rest } = manifest.stretches[1]!;
    expect([manifest.stretches[0], rest]).toEqual(old.stretches);
  });

  // Why: hours of training must not be refused for a damaged line.
  it("opens with its splats where the measured lines are damaged", async () => {
    const m = await goodManifest();
    const stretches = m.stretches.map((s) => ({ ...s, measurements: [1] }));
    const read = await opened(await zipOf({ ...m, stretches }));
    expect(read.manifest).toEqual(m);
    expect((await read.readStretch(1)).kind).toBe("read");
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

describe("the walked line", () => {
  const LINE: WalkedLine = [
    [
      { atM: 0, position: [0, 1.5, 0], look: [0, 0, -1] },
      { atM: 1.02, position: [1.02, 1.5, 0], look: [0.71, 0, -0.71] },
    ],
    [{ atM: 9.4, position: [9, 1.5, 3], look: [1, 0, 0] }],
  ];
  const withLine = async (line: unknown) =>
    opened(await zipOf({ ...(await goodManifest()), line }));

  // Why: a gap between two pieces is a place where nobody knows how the
  // walk went on; joined, a camera would be led through a wall.
  it("is handed out in its pieces, without what the format does not name", async () => {
    const pkg = await withLine(
      LINE.map((piece) => piece.map((point) => ({ ...point, more: 1 }))),
    );
    expect(pkg.manifest.line).toEqual(LINE);
    expect(pkg.lineDamaged).toBe(false);
  });

  // Why: a walk of no known positions is a file without a line, not a
  // damaged one.
  it.each([[null], [[]]])("may be missing: %j", async (line) => {
    const pkg = await withLine(line);
    expect(pkg.manifest.line).toEqual(line);
    expect(pkg.lineDamaged).toBe(false);
  });

  // Why: the splats are the hour of training, the line is only a help to
  // look at them. A damaged line must cost the line and not the file, and a
  // half-read one would lead a camera off the walk.
  it.each<[string, unknown]>([
    ["missing", undefined],
    ["text", "far"],
    ["a list of points without pieces", LINE[0]],
    ["an empty piece", [[]]],
    ["a point without a metre", [[{ ...LINE[0]![0], atM: undefined }]]],
    ["a metre below zero", [[{ ...LINE[0]![0], atM: -1 }]]],
    ["a position of two numbers", [[{ ...LINE[0]![0], position: [1, 2] }]]],
    [
      "a position that is no number",
      [[{ ...LINE[0]![0], position: [1, 2, null] }]],
    ],
    ["no direction", [[{ ...LINE[0]![0], look: null }]]],
    ["a direction of no length", [[{ ...LINE[0]![0], look: [0, 0, 0] }]]],
    ["a direction of length 5", [[{ ...LINE[0]![0], look: [5, 0, 0] }]]],
    ["metres that run backwards", [[LINE[0]![1], LINE[0]![0]]]],
    ["one bad point among good ones", [...LINE, [{ atM: 12 }]]],
  ])("costs only the line when it is damaged: %s", async (_what, line) => {
    const pkg = await withLine(line);
    expect(pkg.manifest.line).toBeNull();
    expect(pkg.lineDamaged).toBe(true);
    expect((await pkg.readStretch(1)).kind).toBe("read");
  });
});

describe("refusing a file whole", () => {
  it("refuses a file that is no zip", async () => {
    expect((await refusalOf(new Blob(["hello"]))).kind).toBe("not-a-zip");
    expect((await refusalOf(new Blob([]))).kind).toBe("not-a-zip");
  });

  // Why: a file that was not copied to its end has lost the list of what is
  // in it, which stands at the end. "Not a splat file" would send the person
  // looking for another one; what helps is to copy this one again.
  it.each([0.6, 0.99])("tells a zip that was cut off: %d", async (share) => {
    const file = await tinyPackage([PLY_A, PLY_B]);
    const cut = file.slice(0, Math.floor(file.size * share));
    expect((await refusalOf(cut)).kind).toBe("cut-off");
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
    [
      "stretches[1].number",
      (_, s) => Object.assign(s, { number: 2, splat: "stretches/02.ply" }),
    ],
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

  // Why: the path comes from the file. Followed as written, it could point a
  // stretch at another entry, or at another stretch's splat: two stretches
  // would then show one place, or have changed places, and nothing would
  // look wrong. The writer's path for the stretch's number is the only one.
  it.each([
    "stretches/02.ply",
    "stretches/1.ply",
    "splat-package.json",
    "stretches/a.ply",
    "stretches/../01.ply",
    "stretches/01.ply\n",
    "x/stretches/01.ply",
    "stretches/٠١.ply",
  ])("refuses a manifest whose stretch 1 points at %j", async (splat) => {
    const manifest = await goodManifest();
    const [first, second] = manifest.stretches;
    const stretches = [{ ...first, splat }, second];
    expect(
      await refusalOf(await zipOf({ ...manifest, stretches })),
    ).toMatchObject({ kind: "bad-manifest", field: "stretches[0].splat" });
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
      (await refusalOf(await zipOf({ format: "splat-package", version: 3 })))
        .kind,
    ).toBe("newer-version");
  });

  // Why: raising the version must not turn every file saved before into one
  // from "a newer version", which no update of the page would ever open. A
  // page that is told the page's own version instead of the file's could not
  // say that this file is from before the line was saved.
  it("opens an older version, says which, and that it has no line", async () => {
    const { line: _line, ...older } = await goodManifest();
    const pkg = await opened(await zipOf({ ...older, version: 0 }));
    expect(pkg.manifest.version).toBe(0);
    expect(pkg.manifest.line).toBeNull();
    expect(pkg.lineDamaged).toBe(false);
    expect((await pkg.readStretch(2)).kind).toBe("read");
    // Its fields are judged like any other file's.
    expect(
      (await refusalOf(await zipOf({ format: "splat-package", version: 0 })))
        .kind,
    ).toBe("bad-manifest");
  });

  // Why: two manifests can say two things, and which one is read would be
  // chance; a file that shows one walk here and another elsewhere is not
  // one to open.
  it("refuses a zip that holds the manifest twice", async () => {
    const manifest = JSON.stringify(await goodManifest());
    const zip = await packFilesAsZip([
      { path: "splat-package.json", data: manifest },
      { path: "splat-package.jsox", data: "{}" },
      { path: "stretches/01.ply", data: new Uint8Array(PLY_A) },
    ]);
    expect((await opened(zip)).manifest.stretches).toHaveLength(2);
    expect(
      await refusalOf(
        await renamed(zip, "splat-package.jsox", "splat-package.json"),
      ),
    ).toMatchObject({ kind: "bad-manifest", field: "manifest" });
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

describe("a package that was never packed", () => {
  const partsOf = async (splats: [number, ArrayBuffer][]) => ({
    manifest: await goodManifest(),
    splats: new Map(splats.map(([n, ply]) => [n, new Blob([ply])])),
  });

  // Why: the page has the stretches of its run already. Packing them for a look
  // would hold a walk of 300 MB twice; the rules of a file still apply.
  it("reads like the file", async () => {
    const pkg = openSplatParts(
      await partsOf([
        [1, PLY_A],
        [2, PLY_B],
      ]),
    );
    if (pkg.kind === "refused") throw new Error(pkg.refusal.sentence);
    expect(pkg.manifest).toEqual(await goodManifest());
    const second = await pkg.readStretch(2);
    if (second.kind === "refused") throw new Error(second.refusal.sentence);
    expect(new Uint8Array(second.bytes)).toEqual(new Uint8Array(PLY_B));
    await expect(pkg.readStretch(7)).rejects.toThrow(RangeError);
  });

  it("is refused like the file", async () => {
    const parts = await partsOf([[1, PLY_A.slice(0, -4)]]);
    const pkg = openSplatParts(parts);
    if (pkg.kind === "refused") throw new Error(pkg.refusal.sentence);
    expect(await pkg.readStretch(1)).toMatchObject({
      refusal: { kind: "stretch-unreadable" },
    });
    expect(await pkg.readStretch(2)).toMatchObject({
      refusal: { kind: "stretch-missing" },
    });
    expect(openSplatParts({ ...parts, splats: new Map() })).toMatchObject({
      refusal: { kind: "no-splat" },
    });
    expect(openSplatParts({ ...parts, manifest: "no" })).toMatchObject({
      refusal: { kind: "bad-manifest" },
    });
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

  // Why: as with two manifests, which of the two splats is drawn would be
  // chance.
  it("refuses a stretch whose file is in the zip twice", async () => {
    const zip = await zipOf(await goodManifest(), {
      "stretches/01.ply": PLY_A,
      "stretches/0x.ply": PLY_B,
      "stretches/02.ply": PLY_B,
    });
    const pkg = await opened(
      await renamed(zip, "stretches/0x.ply", "stretches/01.ply"),
    );
    expect(await pkg.readStretch(1)).toMatchObject({
      kind: "refused",
      refusal: { kind: "stretch-unreadable" },
    });
    expect((await pkg.readStretch(2)).kind).toBe("read");
  });

  // Why: a file on a stick that was pulled out, or changed on disk after it
  // was opened, is not a damaged one: picking it again helps, and "damaged"
  // would have the person throw it away.
  it("says so when the file can no longer be read", async () => {
    const file = await tinyPackage([PLY_A]);
    const pkg = await opened(file);
    const slice = vi.spyOn(file, "slice").mockImplementation(() => {
      const gone = new Blob();
      gone.arrayBuffer = () =>
        Promise.reject(new DOMException("gone", "NotReadableError"));
      return gone;
    });
    expect(await pkg.readStretch(1)).toEqual({
      kind: "refused",
      refusal: {
        kind: "unreadable",
        sentence:
          "The browser could not read this file: it may have been moved or changed since you picked it.",
      },
    });
    // Nothing is remembered: with the file back, the stretch reads.
    slice.mockRestore();
    expect((await pkg.readStretch(1)).kind).toBe("read");
  });

  // Why: the browser keeps the unpacked stretch outside the page's memory
  // until its bytes are asked for; a phone that cannot make room for them
  // has a whole file and too little memory, not a damaged file.
  it("says so when there is no memory for the stretch", async () => {
    const pkg = await opened(await tinyPackage([PLY_A]));
    const { arrayBuffer } = Blob.prototype;
    vi.spyOn(Blob.prototype, "arrayBuffer").mockImplementation(function (
      this: Blob,
    ) {
      // The unpacked stretch, not a part of the zip.
      return this.type === "application/octet-stream"
        ? Promise.reject(new RangeError("Array buffer allocation failed"))
        : arrayBuffer.call(this);
    });
    expect(await pkg.readStretch(1)).toEqual({
      kind: "refused",
      refusal: {
        kind: "no-memory",
        sentence:
          "Stretch 1 cannot be opened: there is not enough memory for it.",
      },
    });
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
