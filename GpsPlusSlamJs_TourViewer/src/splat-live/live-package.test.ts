import { PHOTO_POSITIONS_ENTRY } from "gps-plus-slam-app-framework/ar/photo-positions-file";
import { describe, expect, it } from "vitest";
import { recordingFoldersOf } from "../tour-read-set.js";
import { withZipBlobDirectory, zipBlobEntryNames } from "../zip-blob.js";
import { readSplatPackage } from "../splat-view/read-splat-package.js";
import { lookOf, reasonsOf } from "../splat-viewer/viewer-words.js";
import {
  readRecordingPositions,
  readSplatInputs,
  type SplatInputs,
} from "../splat-trainer/recording-reader.js";
import { plyToSpz } from "../splat-view/spz-file.js";
import { sparkInNode } from "../test-support/spark-worker.js";
import {
  type LivePackage,
  livePackage,
  type PackageFiles,
} from "./live-package.js";
import { ROW } from "./start-discs.js";
import { splatFile } from "./splat-file.js";

const row = (x: number, opacity: number): number[] => [
  ...[x, 0, -2, -3, -3, -4],
  ...[1, 0, 0, 0, 0, 0, 0, opacity, 0, 0],
];
const frame = {
  ...{ f: 200, cameras: [[0, 0, 0] as const], dilate: 0.1, keepM: 10 },
  trained: [[0, 0, 0] as [number, number, number]],
};

const made = () => {
  const data = Float32Array.from([row(0, 2), row(1, -20), row(50, 2)].flat());
  expect(data.length).toBe(3 * ROW);
  return splatFile({ data, n: 3, sh: null, shK: 0 }, frame);
};

const PACKAGE: LivePackage = {
  census: {
    ...{ frames: 40, pathM: 12.34, frameWidth: 480, frameHeight: 640 },
  } as SplatInputs["census"],
  line: [[{ atM: 0, position: [0, 0, 0], look: [0, 0, -1] }]],
  stretch: { id: "w0", index: 0, fromM: 0, toM: 12.34, frames: 40 },
  result: {
    ...{ step: 8000, splats: 1, heldOutDb: 21.5, atCameraDb: 26 },
    ...{ photosUsed: 35, speed: { steps: 0, s: 0, restedS: 0 } },
  },
  positions: "corrected",
  settings: { goodHeldOutDb: 20, weakHeldOutDb: 16 },
};

/** The zip of `p` with a PLY and nothing beside it but what `over` says. */
const zipped = (p: LivePackage, over: Partial<PackageFiles> = {}) =>
  livePackage(p, {
    ...{ splat: made().ply, kind: "ply", logText: "", poses: "the poses" },
    ...{ positionsFile: null, ...over },
  });

describe("the saved package", () => {
  // Why this test matters: this is the zip whoever saves gets. The splat in it
  // is another file than the PLY, and the viewer has to find it by what the
  // manifest says, with the version that older pages refuse in plain words.
  it("carries an SPZ and the photos' poses, and opens in the viewer's reader", async () => {
    const spz = await plyToSpz(await made().ply.arrayBuffer());
    const zip = await zipped(PACKAGE, { splat: new Blob([spz]), kind: "spz" });
    expect([...(await zipBlobEntryNames(zip))].sort()).toEqual(
      ["poses.json", "splat-package.json", "stretches/01.spz"].sort(),
    );
    const read = await readSplatPackage(zip, sparkInNode);
    if (read.kind !== "read") throw new Error(read.refusal.sentence);
    expect(read.manifest).toMatchObject({
      ...{ version: 2, stretches: [{ splat: "stretches/01.spz" }] },
    });
    expect(await read.readStretch(1)).toMatchObject({
      ...{ kind: "read", splats: 1 },
    });
    const poses = await withZipBlobDirectory(zip, async (dir) =>
      (await dir.read("poses.json")).text(),
    );
    expect(poses).toBe("the poses");
  });

  // Why this test matters: where no SPZ could be made the zip is the one that
  // every page can open, older ones too.
  it("with a PLY is a file of the version older pages read", async () => {
    const read = await readSplatPackage(await zipped(PACKAGE));
    expect(read).toMatchObject({ manifest: { version: 1 } });
  });

  // Why this test matters: the exact positions exist nowhere else once the page
  // is closed, and a viewer that does not know them must open the file as ever.
  // Taken for a recording, the file would be refused as a broken one.
  it("carries the photos' positions beside the splat, and is no recording", async () => {
    const zip = await zipped(PACKAGE, {
      positionsFile: "the positions",
    });
    const read = await readSplatPackage(zip);
    if (read.kind !== "read") throw new Error(read.refusal.sentence);
    expect(await read.readStretch(1)).toMatchObject({ kind: "read" });
    const names = await zipBlobEntryNames(zip);
    expect(recordingFoldersOf(names)).toEqual([]);
    expect(await readRecordingPositions(zip, "")).toBe("the positions");
    expect(await readSplatInputs(zip)).toMatchObject({
      ...{ kind: "refused", reason: expect.stringMatching(/no recording/) },
    });
    const plain = await zipped(PACKAGE);
    expect(await zipBlobEntryNames(plain)).not.toContain(PHOTO_POSITIONS_ENTRY);
  });

  // Why this test matters: the page's only lasting result is this file, and
  // the viewer that opens it knows nothing of this page.
  it("opens in the viewer's reader, with the log and the run's numbers", async () => {
    const zip = await zipped(PACKAGE, { logText: "what happened" });
    const read = await readSplatPackage(zip);
    if (read.kind !== "read") throw new Error(read.refusal.sentence);
    expect(read.manifest.stretches).toMatchObject([
      {
        ...{ number: 1, verdict: "good", marked: false, heldOutDb: 21.5 },
        positions: "corrected",
      },
    ]);
    const stretch = await read.readStretch(1);
    expect(stretch).toMatchObject({ kind: "read", splats: 1 });
    const log = await withZipBlobDirectory(zip, async (dir) =>
      (await dir.read("run-log.txt")).text(),
    );
    expect(log).toBe("what happened");
  });

  // Why this test matters: a run that stopped half way leaves a splat nobody
  // checked. The file must open, and must not pass for a good one.
  it("opens without a score, and says that it has none", async () => {
    const zip = await zipped({ ...PACKAGE, result: null });
    const read = await readSplatPackage(zip);
    if (read.kind !== "read") throw new Error(read.refusal.sentence);
    const [stretch] = read.manifest.stretches;
    if (stretch === undefined) throw new Error("no stretch");
    expect(stretch).toMatchObject({
      ...{ verdict: null, marked: true, heldOutDb: null, atCameraDb: null },
    });
    expect(lookOf(stretch, true)).toBe("weak");
    expect(reasonsOf(stretch)).toMatch(/before it was checked/);
    expect(await read.readStretch(1)).toMatchObject({ kind: "read" });
  });

  // Why this test matters: invisible splats are about half of a trained model
  // and cost the phone as much as the others at each renewal.
  it("leaves out splats nobody can see and those far from every camera", () => {
    expect(made().splats).toBe(1);
  });

  // Why this test matters: without the far background the view has holes where
  // the depth readings end, and each splat must keep its own colour terms when
  // one before it is dropped.
  it("keeps the far background when asked, each splat with its own colour", async () => {
    const data = Float32Array.from([row(1, -20), row(0, 2), row(50, 2)].flat());
    const sh = Float32Array.from({ length: 27 }, (_, i) => Math.floor(i / 9));
    const file = splatFile(
      { data, n: 3, sh, shK: 3 },
      { ...frame, keepM: null },
    );
    expect(file.splats).toBe(2);
    const bytes = await file.ply.arrayBuffer();
    const head = new TextDecoder("latin1").decode(bytes);
    const from = head.indexOf("end_header\n") + "end_header\n".length;
    const names = head
      .slice(0, from)
      .split("\n")
      .filter((l) => l.startsWith("property"))
      .map((l) => l.split(" ")[2]);
    const values = new Float32Array(bytes.slice(from));
    const colours = [0, 1].map((i) =>
      names.flatMap((name, k) =>
        name?.startsWith("f_rest") ? [values[i * names.length + k]] : [],
      ),
    );
    expect(colours).toEqual([Array(9).fill(1), Array(9).fill(2)]);
  });
});
