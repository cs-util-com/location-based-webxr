/**
 * Why these tests matter: a package whose splats are SPZs is read by the
 * renderer's own reader, not by ours, and its places are what a tap points
 * at and what the view is framed by. So the real reader runs here.
 */
import { packFilesAsZip } from "gps-plus-slam-app-framework/storage";
import { describe, expect, it, vi } from "vitest";

import { plyOf, tinyPackage } from "../checks/splat-view/tiny-package.js";
import { sparkInNode } from "../test-support/spark-worker.js";
import {
  readSplatPackage,
  type SpzDecoder,
  type SplatPackageRead,
} from "./read-splat-package.js";
import { plyToSpz } from "./spz-file.js";

const PLY = plyOf([
  { position: [1, 2, -3], colour: [1, 0, 0], radiusM: 0.1 },
  { position: [-4, 5.5, 60], colour: [0, 0, 1], radiusM: 0.1, opacity: 0.1 },
]);

type Opened = Extract<SplatPackageRead, { kind: "read" }>;
async function opened(
  file: Blob,
  decoder: SpzDecoder = sparkInNode,
): Promise<Opened> {
  const read = await readSplatPackage(file, decoder);
  if (read.kind === "refused") throw new Error(read.refusal.sentence);
  return read;
}

/** A package of one stretch with `splat` at `path`, as version `version`. */
async function packed(
  splat: Uint8Array<ArrayBuffer>,
  { path = "stretches/01.spz", version = 2 } = {},
): Promise<Blob> {
  const { manifest } = await opened(await tinyPackage([PLY]));
  const stretches = manifest.stretches.map((s) => ({ ...s, splat: path }));
  return packFilesAsZip([
    {
      path: "splat-package.json",
      data: JSON.stringify({ ...manifest, version, stretches }),
    },
    { path, data: splat },
  ]);
}

describe("a package whose splat is an SPZ", () => {
  // Why: it is what the live page saves; read wrongly the walk is lost.
  it("opens with the splats, their box and what a tap can point at", async () => {
    const spz = await plyToSpz(PLY);
    const read = await opened(await packed(spz));
    expect(read.manifest.version).toBe(2);
    const stretch = await read.readStretch(1);
    if (stretch.kind === "refused") throw new Error(stretch.refusal.sentence);
    expect(stretch.splats).toBe(2);
    expect(stretch.decoded?.numSplats).toBe(2);
    expect(new Uint8Array(stretch.bytes)).toEqual(spz);
    expect(stretch.solid).toHaveLength(1);
    const { min, max } = stretch.bounds;
    [-4, 2, -3].forEach((x, a) => expect(min[a]).toBeCloseTo(x, 3));
    [1, 5.5, 60].forEach((x, a) => expect(max[a]).toBeCloseTo(x, 3));
  });

  // Why: version 1 had no SPZ. A page that let one in there would hide from
  // the writer that older pages call such a file damaged.
  it("is refused under the version that had none", async () => {
    const zip = await packed(await plyToSpz(PLY), { version: 1 });
    expect(await readSplatPackage(zip)).toMatchObject({
      refusal: { kind: "bad-manifest", field: "stretches[0].splat" },
    });
  });

  // Why: the newer version may still hold a PLY, where no SPZ could be made.
  it("still takes a PLY", async () => {
    const zip = await packed(new Uint8Array(PLY), { path: "stretches/01.ply" });
    const stretch = await (await opened(zip)).readStretch(1);
    expect(stretch).toMatchObject({ kind: "read", splats: 2 });
    expect(stretch).not.toHaveProperty("decoded");
  });

  // Why: the file is untrusted. A few bytes may claim any number of splats,
  // and Spark would make room for them all.
  it("calls a broken one damaged, and does not ask Spark about a wild claim", async () => {
    const spz = await plyToSpz(PLY);
    const kindOf = async (bytes: Uint8Array<ArrayBuffer>, d?: SpzDecoder) => {
      const read = await (await opened(await packed(bytes), d)).readStretch(1);
      return read.kind === "refused" ? read.refusal.kind : read.kind;
    };
    const never = vi.fn(() => Promise.reject(new Error("asked")));
    const claiming = (splats: number) => {
      const bytes = spz.slice();
      new DataView(bytes.buffer).setUint32(8, splats, true);
      return bytes;
    };
    const wild: SpzDecoder = () => Promise.resolve(never);
    expect(await kindOf(claiming(4e9), wild)).toBe("stretch-unreadable");
    expect(await kindOf(new Uint8Array(PLY), wild)).toBe("stretch-unreadable");
    expect(await kindOf(new Uint8Array(3), wild)).toBe("stretch-unreadable");
    expect(never).not.toHaveBeenCalled();
    expect(await kindOf(claiming(3))).toBe("stretch-unreadable");
    expect(await kindOf(spz.slice(0, 60))).toBe("stretch-unreadable");
  });

  // Why: a device that cannot start the reader has a good file; "damaged"
  // would make the person throw it away.
  it("does not blame the file where the reader does not start", async () => {
    const read = await opened(await packed(await plyToSpz(PLY)), () =>
      Promise.reject(new Error("offline")),
    );
    expect(await read.readStretch(1)).toMatchObject({
      refusal: { kind: "no-reader" },
    });
  });
});
