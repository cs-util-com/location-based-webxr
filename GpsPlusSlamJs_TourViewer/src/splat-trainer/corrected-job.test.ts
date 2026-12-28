import type { DepthSample } from "gps-plus-slam-app-framework/state";
import type { PhotoPosesOutcome } from "gps-plus-slam-app-framework/ar/photo-poses";
import { rotateVectorByQuaternion } from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import { describe, expect, it } from "vitest";

import { correctedJob } from "./corrected-job.js";
import {
  depthSeeds,
  shellSeeds,
  splatCamera,
  type CameraPose,
  type WindowJob,
  type WindowPhoto,
} from "./splat-inputs.js";

/**
 * Why these tests matter: everything that hangs on a camera has to move with
 * it. Depth points left behind start the splat in the wrong place, a shell
 * left behind doubles the background, and nothing reports either.
 */

const W = 64;
const H = 48;
const K = { fx: 40, fy: 40, cx: 32, cy: 24 };
const P = [1.25, 0, 0, 0, 0, 5 / 3, 0, 0, 0, 0, -1, -1, 0, 0, -0.02, 0];
type Outcome = Extract<PhotoPosesOutcome, { used: true }>;

const LENS = { fx: 41, fy: 42, cx: 31, cy: 23, k: 0.05, k2: -0.01 };

/** A quarter turn to the left about the vertical, and a step. */
const S = Math.SQRT1_2;
const TURN = [0, S, 0, S] as const;
const STEP = [0.5, -0.2, 2] as const;
const moved = (p: readonly number[]): [number, number, number] => {
  const [x, y, z] = rotateVectorByQuaternion(
    [...TURN],
    p as [number, number, number],
  );
  return [x + STEP[0], y + STEP[1], z + STEP[2]];
};
const movedPose = (p: CameraPose): CameraPose => {
  // TURN times p.rotation.
  const [ax, ay, az, aw] = TURN;
  const [bx, by, bz, bw] = p.rotation;
  return {
    position: moved(p.position),
    rotation: [
      aw * bx + ax * bw + ay * bz - az * by,
      aw * by - ax * bz + ay * bw + az * bx,
      aw * bz + ax * by - ay * bx + az * bw,
      aw * bw - ax * bx - ay * by - az * bz,
    ],
  };
};

const poseAt = (i: number): CameraPose => ({
  position: [i, 1.5, -i / 2],
  rotation: [0, Math.sin(i / 10), 0, Math.cos(i / 10)],
});

/** A reading taken a little beside the photo, as the next frame is. */
const sampleAt = (i: number): DepthSample =>
  ({
    timestamp: i,
    cameraPos: [i + 0.01, 1.5, -i / 2],
    cameraRot: [...poseAt(i).rotation],
    points: [
      { screenX: 0.3, screenY: 0.4, depthM: 2 },
      { screenX: 0.8, screenY: 0.7, depthM: 3 },
    ],
    projectionMatrix: P,
  }) as unknown as DepthSample;

function photo(i: number, train: boolean): WindowPhoto {
  const name = `p${String(i)}.jpg`;
  return {
    name,
    entry: `rec/${name}`,
    train,
    camera: splatCamera(name, poseAt(i), K, W, H),
    pose: poseAt(i),
    depth: train ? [sampleAt(i)] : [],
    shell: i === 0,
  };
}

const JOB: WindowJob = {
  photos: [photo(0, true), photo(1, false), photo(2, true), photo(3, false)],
  evalFrames: ["p1.jpg", "p3.jpg"],
  maxIters: 8000,
  deadlineMs: 1,
  prepareCapMs: 2,
  photoBudgetBytes: 3,
  maxSplats: 4,
  lowMem: true,
  keepM: 32,
  trainPositions: [poseAt(0).position, poseAt(2).position],
  seedVoxelM: 0.05,
  shellVoxelM: 1,
  shellDistanceM: 40,
  shellGridPx: 16,
  etaMinIterations: 200,
};

/** What the worker answers for `pose` in place of each recorded one. */
const outcome = (
  pose: (p: CameraPose) => CameraPose,
  carried: readonly number[] = [],
): Outcome => ({
  used: true,
  photos: JOB.photos.map((p, index) => ({
    index,
    position: pose(p.pose).position as [number, number, number],
    rotation: pose(p.pose).rotation as [number, number, number, number],
    heldOut: !p.train,
    carried: carried.includes(index),
  })),
  lens: LENS,
  report: {} as Outcome["report"],
});

const SIZE = { width: W, height: H };
const grey = (): [number, number, number] => [0.5, 0.5, 0.5];
const closeTo = (a: readonly number[], b: readonly number[]): void =>
  a.forEach((v, i) => expect(v).toBeCloseTo(b[i] ?? NaN, 4));

describe("correctedJob", () => {
  it("moves cameras, depth points, shell and crop positions with their photos", () => {
    const r = correctedJob(JOB, outcome(movedPose), SIZE);
    if (r.kind !== "corrected") throw new Error(r.why);
    const { job } = r;
    expect(job.photos.map((p) => p.name)).toEqual(
      JOB.photos.map((p) => p.name),
    );
    // The lens too, its centre counted from the pixel's edge.
    const lens = { fx: 41, fy: 42, cx: 31.5, cy: 23.5 };
    job.photos.forEach((p, i) => {
      const before = JOB.photos[i];
      if (before === undefined) throw new Error("no photo");
      const want = splatCamera(p.name, movedPose(before.pose), lens, W, H);
      expect(p.camera).toMatchObject({ ...lens, width: W, height: H });
      closeTo(p.camera.R_w2c_rowmajor, want.R_w2c_rowmajor);
      closeTo(p.camera.t_w2c, want.t_w2c);
      const points = depthSeeds(before.depth, W, H, grey);
      const after = depthSeeds(p.depth, W, H, grey);
      expect(after).toHaveLength(points.length);
      after.forEach((s, k) => closeTo(s.X, moved(points[k]?.X ?? [])));
    });
    const shell = (p: WindowPhoto | undefined) =>
      p === undefined
        ? []
        : shellSeeds(p.pose, K, W, H, { distanceM: 40, gridPx: 16 }, grey);
    const [was, is] = [shell(JOB.photos[0]), shell(job.photos[0])];
    expect(was.length).toBeGreaterThan(0);
    is.forEach((s, k) => closeTo(s.X, moved(was[k]?.X ?? [])));
    job.trainPositions.forEach((p, i) =>
      closeTo(p, moved(JOB.trainPositions[i] ?? [])),
    );
    expect(r.bend).toEqual({ k: 0.05, k2: -0.01 });
  });

  // Why: only what hangs on a camera changes; the steps, limits and lengths
  // the person was told must not.
  it("leaves the rest of the job and the given one as they were", () => {
    const before = structuredClone(JOB);
    const r = correctedJob(JOB, outcome(movedPose), SIZE);
    if (r.kind !== "corrected") throw new Error(r.why);
    expect(JOB).toEqual(before);
    const { photos, trainPositions, ...rest } = r.job;
    const { photos: _p, trainPositions: _t, ...was } = JOB;
    expect([photos.length, trainPositions.length]).toEqual([4, 2]);
    expect(rest).toEqual(was);
    expect(photos.map((p) => [p.entry, p.train, p.shell])).toEqual(
      JOB.photos.map((p) => [p.entry, p.train, p.shell]),
    );
  });

  // Why: a held-out photo without a place of its own would score the splat
  // for the photo's error. One to train on still shows the place.
  it("lets go of a held-out photo that was only carried along, not of a trained one", () => {
    const r = correctedJob(JOB, outcome(movedPose, [1, 2]), SIZE);
    if (r.kind !== "corrected") throw new Error(r.why);
    expect(r.job.photos.map((p) => p.name)).toEqual([
      "p0.jpg",
      "p2.jpg",
      "p3.jpg",
    ]);
    expect(r.job.evalFrames).toEqual(["p3.jpg"]);
    expect(r.job.trainPositions).toHaveLength(2);
  });

  // Why: without a held-out photo the sharper version counts as weak, although
  // the recorded positions would have given it a real score.
  it("refuses an answer that leaves no held-out photo", () => {
    expect(correctedJob(JOB, outcome(movedPose, [1, 3]), SIZE)).toMatchObject({
      kind: "unusable",
      why: expect.stringMatching(/held-out/) as string,
    });
    // A job planned without any has nothing to lose.
    const none = {
      ...JOB,
      photos: JOB.photos.map((p) => ({ ...p, train: true })),
    };
    expect(correctedJob(none, outcome(movedPose), SIZE).kind).toBe("corrected");
  });

  // Why: the lens is in pixels of the photos as they were given; the job's
  // cameras are in those the recording says.
  it("brings the lens from the photos' size to the job's", () => {
    const twice = { ...LENS, fx: 82, fy: 84, cx: 62.5, cy: 46.5 };
    const r = correctedJob(
      JOB,
      { ...outcome((p) => p), lens: twice },
      { width: 2 * W, height: 2 * H },
    );
    if (r.kind !== "corrected") throw new Error(r.why);
    expect(r.job.photos[0]?.camera).toMatchObject({
      fx: 41,
      fy: 42,
      cx: 31.5,
      cy: 23.5,
      width: W,
      height: H,
    });
    expect(r.bend).toEqual({ k: 0.05, k2: -0.01 });
  });

  it("refuses a lens that cannot be used, and an answer for other photos", () => {
    const folded = {
      ...outcome(movedPose),
      lens: { ...LENS, k: -3 },
    };
    expect(correctedJob(JOB, folded, SIZE)).toMatchObject({
      kind: "unusable",
      why: expect.stringMatching(/folds/) as string,
    });
    const short = { ...outcome(movedPose), photos: [] };
    expect(correctedJob(JOB, short, SIZE).kind).toBe("unusable");
    expect(
      correctedJob(JOB, outcome(movedPose), { width: 0, height: 0 }).kind,
    ).toBe("unusable");
  });
});
