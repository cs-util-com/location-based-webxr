import { describe, expect, it } from "vitest";
import {
  DEFAULT_HEAD_MOTION,
  HEAD_MOTIONS,
  headPoseAt,
  sampleHeadMotion,
} from "./synthetic-head-motion";

describe("sampleHeadMotion", () => {
  // Why this test matters: the sweeps divide by the interval between samples,
  // so a track one sample short or unevenly spaced would shift every result.
  it("samples evenly, both ends included", () => {
    const track = sampleHeadMotion("walk", { rateHz: 20, durationS: 2 });
    expect(track.times).toHaveLength(41);
    expect(track.times[0]).toBe(0);
    expect(track.times[40]).toBeCloseTo(2, 12);
    expect(track.poses).toHaveLength(41);
  });

  // Why this test matters: a zero or missing rate would loop for ever or
  // give an empty track that passes every bound.
  it.each([0, -5, Number.NaN])("refuses a rate of %s", (rateHz) => {
    expect(() => sampleHeadMotion("walk", { rateHz, durationS: 1 })).toThrow(
      RangeError,
    );
  });
});

describe("the fast motions", () => {
  // Why this test matters: the needed pose rate is set by the fastest nod;
  // a generator that nods slower than it says would approve too low a rate.
  it("nods between 2 and 4 times a second", () => {
    const { times, poses } = sampleHeadMotion("nods", {
      rateHz: 500,
      durationS: 6,
    });
    const crossings = times.filter(
      (_, i) =>
        i > 0 && poses[i - 1]!.rotation[0] < 0 && poses[i]!.rotation[0] >= 0,
    );
    const rates = crossings.slice(1).map((t, i) => 1 / (t - crossings[i]!));
    expect(Math.min(...rates)).toBeGreaterThan(1.95);
    expect(Math.min(...rates)).toBeLessThan(2.3);
    expect(Math.max(...rates)).toBeLessThan(4.05);
    expect(Math.max(...rates)).toBeGreaterThan(3.8);
  });

  // Why this test matters: a stop within one instant needs an endless pose
  // rate. The landing time must brake the position AND the tilt, or the
  // sweep measures the generator instead of the motion.
  it("brakes a hop's landing over the landing time", () => {
    const largestTurn = (landingMs: number): number => {
      const params = { ...DEFAULT_HEAD_MOTION, landingMs };
      const pitch = (t: number): number =>
        2 * Math.asin(headPoseAt("hop", t, params).rotation[0]);
      let worst = 0;
      for (let t = 0.2; t < 0.5; t += 0.001) {
        const bend = pitch(t + 0.001) - 2 * pitch(t) + pitch(t - 0.001);
        worst = Math.max(worst, Math.abs(bend));
      }
      return worst;
    };
    expect(largestTurn(40)).toBeLessThan(largestTurn(0) / 5);
  });

  it.each(HEAD_MOTIONS)("keeps %s between neighbouring samples small", (m) => {
    // Why this test matters: a jump in the generator (a wrapped phase, a
    // repeated period) would read as a motion no pose rate can follow.
    const { poses } = sampleHeadMotion(m, { rateHz: 1000, durationS: 7 });
    for (let i = 1; i < poses.length; i++) {
      const a = poses[i - 1]!.position;
      const b = poses[i]!.position;
      expect(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])).toBeLessThan(
        0.005,
      );
    }
  });
});
