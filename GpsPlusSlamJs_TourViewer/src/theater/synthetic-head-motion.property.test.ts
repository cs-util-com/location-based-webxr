import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { HEAD_MOTIONS, headPoseAt } from "./synthetic-head-motion";

describe("headPoseAt", () => {
  // Why this test matters: everything downstream (slerp, angles, filters)
  // assumes finite numbers and unit quaternions.
  it("gives a finite position and a unit quaternion at any time", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...HEAD_MOTIONS),
        fc.double({ min: 0, max: 600, noNaN: true }),
        fc.double({ min: 0, max: 40, noNaN: true }),
        fc.double({ min: 0, max: 120, noNaN: true }),
        (motion, t, nodAmplitudeDeg, landingMs) => {
          const p = headPoseAt(motion, t, { nodAmplitudeDeg, landingMs });
          expect(p.position.every(Number.isFinite)).toBe(true);
          expect(Math.hypot(...p.rotation)).toBeCloseTo(1, 9);
        },
      ),
    );
  });
});
