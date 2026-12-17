import { describe, expect, it } from "vitest";
import type { Pose } from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import {
  findAccelerationHit,
  findSwingStop,
  judgePoseRate,
  measurePoseRate,
  type PoseSample,
} from "./pose-measures";

const at = (x: number): Pose => ({
  position: [x, 1.6, 0],
  rotation: [0, 0, 0, 1],
});

describe("measurePoseRate", () => {
  // Why this test matters: a screen at 60 Hz over a tracker at 30 Hz hands
  // out every pose twice. Counting frames would report double the real rate.
  it("counts a repeated pose once", () => {
    const samples: PoseSample[] = Array.from({ length: 61 }, (_, i) => ({
      t: i * 16,
      pose: at(Math.floor(i / 2) * 0.01),
    }));
    const rate = measurePoseRate(samples);
    expect(rate.frameIntervals.p50Ms).toBe(16);
    expect(rate.poseIntervals.p50Ms).toBe(32);
    expect(rate.repeatedPoses).toBe(30);
    expect(rate.lostFrames).toBe(0);
  });

  // Why this test matters: lost tracking must show as a long wait for the
  // next pose, not vanish from the numbers.
  it("lets a tracking loss widen the interval", () => {
    const samples: PoseSample[] = [
      { t: 0, pose: at(0) },
      { t: 33, pose: at(0.1) },
      { t: 66, pose: null },
      { t: 99, pose: null },
      { t: 132, pose: at(0.4) },
    ];
    const rate = measurePoseRate(samples);
    expect(rate.lostFrames).toBe(2);
    expect(rate.poseIntervals.maxMs).toBe(99);
  });

  it("has no intervals without poses", () => {
    // Why this test matters: an AR session that never tracked must not read
    // as an infinitely fast one.
    expect(measurePoseRate([]).poseIntervals).toEqual({
      count: 0,
      p50Ms: null,
      p95Ms: null,
      maxMs: null,
    });
  });
});

describe("judgePoseRate", () => {
  const stats = (p50Ms: number, p95Ms: number) => ({
    count: 100,
    p50Ms,
    p95Ms,
    maxMs: p95Ms,
  });

  // Why this test matters: the three outcomes must cover every rate, with no
  // gap between them, and a 60 Hz phone must pass a 60 Hz rule.
  it.each([
    [stats(33.3, 33.4), 25, "pass"],
    [stats(33.3, 40.2), 25, "pass"],
    [stats(33.3, 66), 25, "degrade"],
    [stats(66, 70), 25, "fail"],
    [stats(16.7, 16.8), 60, "pass"],
  ] as const)("%o for %d Hz: %s", (intervals, hz, outcome) => {
    expect(judgePoseRate(intervals, hz)).toBe(outcome);
  });

  it("says so when nothing was measured", () => {
    // Why this test matters: a missing value compared as 0 would pass.
    expect(
      judgePoseRate({ count: 0, p50Ms: null, p95Ms: null, maxMs: null }, 25),
    ).toBe("no-data");
  });
});

/** A phone that swings at `speed` m/s from 1000 ms and stops at `stopMs`. */
function swing(stopMs: number, everyMs: number, phase = 0): PoseSample[] {
  const samples: PoseSample[] = [];
  for (let t = phase; t < 3000; t += everyMs) {
    const moving = Math.min(Math.max(t - 1000, 0), stopMs - 1000);
    samples.push({ t, pose: at(moving * 0.001) });
  }
  return samples;
}

describe("findSwingStop", () => {
  // Why this test matters: the shift between sound and motion is built on
  // this moment; its error must stay well inside the 33 ms between poses.
  it.each([0, 7, 14, 21, 28])(
    "finds the stop between two poses, grid shifted by %d ms",
    (phase) => {
      const stop = findSwingStop(swing(1417, 33.3, phase));
      expect(stop?.t).toBeCloseTo(1417, 0);
      expect(stop?.resolutionMs).toBeCloseTo(33.3, 5);
    },
  );

  // Why this test matters: a swing begins as sharply as it ends; only the
  // loss of speed is the hit.
  it("does not take the start of the swing for its stop", () => {
    expect(findSwingStop(swing(1600, 20))!.t).toBeGreaterThan(1500);
  });

  // Why this test matters: samples that end in the middle of a swing show no
  // stop; their end must not be read as one.
  it("does not take the end of the samples for a stop", () => {
    const cutOff = swing(2900, 33.3).filter((s) => s.t < 2000);
    expect(findSwingStop(cutOff)).toBeNull();
  });

  it("finds nothing in a phone that only drifts", () => {
    // Why this test matters: a take without a swing must be reported as
    // such instead of adding a random shift to the mean.
    const drift = Array.from({ length: 60 }, (_, i) => ({
      t: i * 33,
      pose: at(0.002 * Math.sin(i / 4)),
    }));
    expect(findSwingStop(drift)).toBeNull();
    expect(findSwingStop([])).toBeNull();
  });
});

describe("findAccelerationHit", () => {
  // Why this test matters: it is the finer clock the pose-side stop is
  // checked against.
  it("finds the sharpest jump, not the swing", () => {
    const samples = Array.from({ length: 100 }, (_, i) => {
      const swinging = i > 30 && i < 60 ? 4 * Math.sin((i - 30) / 10) : 0;
      return { t: i * 16, x: i === 60 ? 45 : swinging, y: 9.8, z: 0 };
    });
    expect(findAccelerationHit(samples)).toEqual({
      t: 960,
      resolutionMs: 16,
    });
  });

  it("finds nothing in a phone held still", () => {
    // Why this test matters: as for the swing, no hit is an answer.
    const still = Array.from({ length: 50 }, (_, i) => ({
      t: i * 16,
      x: 0.1 * (i % 2),
      y: 9.8,
      z: 0,
    }));
    expect(findAccelerationHit(still)).toBeNull();
  });
});
