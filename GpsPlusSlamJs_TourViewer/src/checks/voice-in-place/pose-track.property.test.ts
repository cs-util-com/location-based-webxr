import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  HEAD_MOTIONS,
  sampleHeadMotion,
} from "../../theater/synthetic-head-motion";
import { recordTrack } from "./pose-track";

const START_MS = 5000;

const motions = fc.record({
  motion: fc.constantFrom(...HEAD_MOTIONS),
  rateHz: fc.integer({ min: 10, max: 72 }),
  durationS: fc.double({ min: 0.5, max: 4, noNaN: true }),
});

describe("a recorded track", () => {
  // Why this test matters: a rotation of another length than one scales the
  // figure and bends every angle taken from it.
  it("keeps every rotation at length one, at any time", () => {
    fc.assert(
      fc.property(
        motions,
        fc.double({ min: -1, max: 6, noNaN: true }),
        ({ motion, ...options }, t) => {
          const { times, poses } = sampleHeadMotion(motion, options);
          const recorder = recordTrack(START_MS, poses[0]!);
          times.forEach((s, i) => recorder.add(START_MS + s * 1000, poses[i]!));
          const pose = recorder.from(START_MS)(t);
          expect(Math.hypot(...pose.rotation)).toBeCloseTo(1, 9);
          expect(pose.position.every(Number.isFinite)).toBe(true);
        },
      ),
    );
  });

  // Why this test matters: what was recorded is the truth; playing it back
  // may fill the time between two poses, never change one.
  it("gives a recorded pose back at its own time", () => {
    fc.assert(
      fc.property(motions, fc.nat(), ({ motion, ...options }, pick) => {
        const { times, poses } = sampleHeadMotion(motion, options);
        const recorder = recordTrack(START_MS - 20, poses[0]!);
        times.forEach((s, i) => recorder.add(START_MS + s * 1000, poses[i]!));
        const i = pick % times.length;
        const pose = recorder.from(START_MS)(times[i]!);
        const near = [...pose.position, ...pose.rotation];
        [...poses[i]!.position, ...poses[i]!.rotation].forEach((v, k) =>
          expect(near[k]).toBeCloseTo(v, 6),
        );
      }),
    );
  });
});
