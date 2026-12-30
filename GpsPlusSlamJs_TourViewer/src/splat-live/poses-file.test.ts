import { describe, expect, it } from "vitest";

import { splatCamera } from "../splat-trainer/splat-inputs.js";
import { trainerCamera } from "./live-photos.js";
import { joinPoses, posesFile } from "./poses-file.js";

interface Photo {
  readonly name: string;
  readonly worldToCamera: readonly number[];
  readonly [lens: string]: unknown;
}
const photosOf = (text: string) =>
  (JSON.parse(text) as { photos: readonly Photo[] }).photos;

/** `point` in the camera, times a matrix of four rows as the sidecar says. */
function seenBy(m: readonly number[], point: readonly number[]): number[] {
  const p = [...point, 1];
  return [0, 1, 2, 3].map((r) =>
    p.reduce((sum, x, c) => sum + (m[r * 4 + c] ?? NaN) * x, 0),
  );
}

const pose = {
  position: [1200.5, 1.6, -340.25] as [number, number, number],
  // Turned about all three axes.
  rotation: [0.1, 0.7, -0.2, Math.sqrt(1 - 0.54)] as [
    number,
    number,
    number,
    number,
  ],
};
const lens = { fx: 480, fy: 470, cx: 241, cy: 318 };
const camera = splatCamera("frame-1", pose, lens, 480, 640);
const photo = { entry: "walk/images/frame-1.jpg", train: true, camera };

// Why this test matters: the file is for other programs, which can only take
// it at its word. A matrix that is the other way round, or a centre half a
// pixel off, lays the photos beside the splat, and nothing says so.
it("puts a point on the pixel where the trainer has it", () => {
  const [found] = photosOf(
    posesFile({ photos: [photo], folder: "walk/", positions: "recorded" }),
  );
  if (found === undefined) throw new Error("no photo");
  const trainer = trainerCamera(camera, 480, 0);
  // In front of the camera, off its middle: along its own view.
  const [r0, r1, r2] = [0, 1, 2].map((r) => trainer.R.slice(r * 3, r * 3 + 3));
  const point = [0, 1, 2].map(
    (a) =>
      (pose.position[a] ?? NaN) +
      0.4 * (r0?.[a] ?? NaN) -
      0.7 * (r1?.[a] ?? NaN) +
      3 * (r2?.[a] ?? NaN),
  );
  const [x = NaN, y = NaN, z = NaN, w] = seenBy(found.worldToCamera, point);
  const { fx, fy, cx, cy } = found as unknown as typeof lens;
  expect(w).toBe(1);
  // The point is 0.4 m to the right and 0.7 m up, so above the middle.
  expect(z).toBeCloseTo(3, 5);
  expect((x / z) * fx + cx).toBeCloseTo((0.4 / 3) * trainer.f + trainer.cx, 2);
  expect((y / z) * fy + cy).toBeCloseTo(
    (-0.7 / 3) * trainer.fy + trainer.cy,
    2,
  );
  expect(((x / z) * fx + cx).toFixed(1)).toBe("305.0");
  expect(((y / z) * fy + cy).toFixed(1)).toBe("208.3");
});

// Why this test matters: a held-out photo is the only fair one to compare the
// splat with, and a photo laid over without its lens is off at the edges. The
// recording's folder carries a name somebody gave it.
it("says how each photo was used, and its lens where it has one", () => {
  const bend = { k: 0.05, k2: -0.01 };
  const text = posesFile({
    photos: [photo, { ...photo, entry: "walk/images/2.jpg", train: false }],
    ...{ folder: "walk/", positions: "corrected", bend },
  });
  expect(text).not.toContain("walk");
  const size = { width: 480, height: 640, ...lens };
  expect(photosOf(text)).toMatchObject([
    {
      ...{ name: "images/frame-1.jpg", use: "trained", ...size },
      ...{ position: "corrected", distortion: bend },
    },
    { name: "images/2.jpg", use: "held-out" },
  ]);
  const [plain] = photosOf(
    posesFile({ photos: [photo], folder: "", positions: "recorded" }),
  );
  expect(plain).toMatchObject({
    ...{ name: "walk/images/frame-1.jpg", position: "recorded" },
  });
  expect(plain).not.toHaveProperty("distortion");
});

describe("the poses of several pieces", () => {
  const photo = (name: string) => ({
    ...{ entry: name, train: true },
    camera: splatCamera(
      name,
      { position: [0, 0, 0], rotation: [0, 0, 0, 1] },
      { fx: 50, fy: 50, cx: 24, cy: 40 },
      48,
      80,
    ),
  });
  const file = (name: string) =>
    posesFile({ photos: [photo(name)], folder: "", positions: "recorded" });

  // Why this test matters: neighbours share photos, each with a place of its
  // own. Another program must know which belongs to which splat.
  it("are one list that says to which splat each belongs", () => {
    const all = JSON.parse(
      joinPoses([
        { number: 1, text: file("a") },
        { number: 3, text: file("a") },
      ]) ?? "",
    ) as { photos: { name: string; stretch: number }[] };
    expect(all).toMatchObject({ format: "splat-poses", version: 1 });
    expect(all.photos.map((p) => [p.name, p.stretch])).toEqual([
      ["a", 1],
      ["a", 3],
    ]);
  });

  // Why this test matters: of one piece the file stays what it was, and a
  // stored text that is damaged must not cost the save.
  it("are that of the one piece alone, and never a reason to fail", () => {
    const text = file("a");
    expect(joinPoses([{ number: 1, text }])).toBe(text);
    const some = joinPoses([
      { number: 1, text: "{ half" },
      { number: 2, text },
    ]);
    expect(JSON.parse(some ?? "")).toMatchObject({ photos: [{ stretch: 2 }] });
    expect(joinPoses([])).toBeNull();
  });
});
