/**
 * `camera-angles.ts` over every value a link accepts (fast-check); the
 * worked examples are in `camera-angles.test.ts`.
 *
 * Why these tests matter: a link pins a heading, a tilt and a distance
 * anywhere in their ranges, and the camera must take exactly that view, not
 * only the few angles an example names; a fold or sign slip at one odd
 * heading would aim a phone sample at another place. The orbit's heading
 * feeds every frame of a sample of any accepted length, so it must stay a
 * heading (in [0, 360)) at any time and be back at the start from the end
 * on, or the last frame shows a view the link did not name.
 *
 * @see camera-angles.ts.md
 */

import { describe, expect, it } from "vitest";
import fc from "fast-check";

import {
  cameraAnglesOf,
  cameraOffsetFor,
  orbitYawDeg,
} from "./camera-angles.js";

describe("cameraOffsetFor and cameraAnglesOf", () => {
  it("round-trips any heading, tilt and distance the links accept", () => {
    fc.assert(
      fc.property(
        fc.double({ min: 0, max: 359.999, noNaN: true }),
        fc.double({ min: 5, max: 89, noNaN: true }),
        fc.double({ min: 1, max: 4800, noNaN: true }),
        (yawDeg, pitchDeg, distanceM) => {
          const back = cameraAnglesOf(
            cameraOffsetFor(yawDeg, pitchDeg, distanceM),
          );
          // Compared as directions, so 359.9999 and 0 count as equal.
          const dYaw = ((back.yawDeg - yawDeg + 540) % 360) - 180;
          expect(Math.abs(dYaw)).toBeLessThan(1e-6);
          expect(back.pitchDeg).toBeCloseTo(pitchDeg, 6);
          expect(back.distanceM).toBeCloseTo(distanceM, 6);
        },
      ),
    );
  });
});

describe("orbitYawDeg", () => {
  it("stays in [0, 360) for any time and any accepted duration", () => {
    fc.assert(
      fc.property(
        fc.double({ min: -1e6, max: 1e7, noNaN: true }),
        fc.double({ min: 5_000, max: 600_000, noNaN: true }),
        (elapsedMs, durationMs) => {
          const yaw = orbitYawDeg(elapsedMs, durationMs);
          expect(yaw).toBeGreaterThanOrEqual(0);
          expect(yaw).toBeLessThan(360);
          // From the end on it is back at the start.
          expect(elapsedMs < durationMs || yaw === 0).toBe(true);
        },
      ),
    );
  });
});
