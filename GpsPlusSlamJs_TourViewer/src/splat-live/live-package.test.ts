import { describe, expect, it } from "vitest";
import { withZipBlobDirectory } from "../zip-blob.js";
import { readSplatPackage } from "../splat-view/read-splat-package.js";
import type { SplatInputs } from "../splat-trainer/recording-reader.js";
import { livePackage } from "./live-package.js";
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

describe("the saved package", () => {
  // Why this test matters: the page's only lasting result is this file, and
  // the viewer that opens it knows nothing of this page.
  it("opens in the viewer's reader, with the log and the kept round's numbers", async () => {
    const zip = await livePackage(
      {
        census: {
          ...{ frames: 40, pathM: 12.34, frameWidth: 480, frameHeight: 640 },
        } as SplatInputs["census"],
        line: [[{ atM: 0, position: [0, 0, 0], look: [0, 0, -1] }]],
        stretch: { id: "w0", index: 0, fromM: 0, toM: 12.34, frames: 40 },
        kept: {
          ...{ round: 2, step: 8000, splats: 1, heldOutDb: 21.5 },
          ...{ atCameraDb: 26, photosUsed: 35 },
          speed: { rest: { steps: 0, s: 0 }, moving: { steps: 0, s: 0 } },
        },
        positions: "corrected",
        settings: { goodHeldOutDb: 20, weakHeldOutDb: 16 },
      },
      made().ply,
      "what happened",
    );
    const read = await readSplatPackage(zip);
    if (read.kind !== "read") throw new Error(read.refusal.sentence);
    expect(read.manifest.stretches).toMatchObject([
      {
        ...{ number: 1, verdict: "good", marked: false, heldOutDb: 21.5 },
        ...{ version: "sharper", positions: "corrected" },
      },
    ]);
    const stretch = await read.readStretch(1);
    expect(stretch).toMatchObject({ kind: "read", splats: 1 });
    const log = await withZipBlobDirectory(zip, async (dir) =>
      (await dir.read("run-log.txt")).text(),
    );
    expect(log).toBe("what happened");
  });

  // Why this test matters: invisible splats are about half of a trained model
  // and cost the phone as much as the others at each renewal.
  it("leaves out splats nobody can see and those far from every camera", () => {
    expect(made().splats).toBe(1);
  });
});
