/**
 * Why this test matters: the zoom stands at any distance, also where no one
 * looked. A weight outside its range burns a colour out, and one that turns
 * back on the way out makes the painted map come and go.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { worldBrightnessAt, worldGroundAt } from "./world-ground.js";

/** 1 m to 100 000 km, as often near the ground as far out. */
const distanceM = fc
  .double({ min: 0, max: 8, noNaN: true })
  .map((power) => 10 ** power);
const ROUNDING = 1e-9;

describe("the world's ground at any distance", () => {
  it("keeps each weight in its range, and none turns back on the way out", () => {
    fc.assert(
      fc.property(distanceM, distanceM, (a, b) => {
        const near = worldGroundAt(Math.min(a, b));
        const far = worldGroundAt(Math.max(a, b));
        for (const g of [near, far]) {
          const { landMix, seaMix, paint, paintSea, edgeM } = g;
          for (const weight of [landMix, seaMix, paint, paintSea]) {
            expect(weight).toBeGreaterThanOrEqual(0);
            expect(weight).toBeLessThanOrEqual(1);
          }
          expect(edgeM).toBeGreaterThanOrEqual(40);
          expect(edgeM).toBeLessThanOrEqual(2000);
        }
        expect(far.landMix).toBeGreaterThanOrEqual(near.landMix - ROUNDING);
        expect(far.seaMix).toBeGreaterThanOrEqual(near.seaMix - ROUNDING);
        expect(far.edgeM).toBeGreaterThanOrEqual(near.edgeM - ROUNDING);
        expect(far.paint).toBeLessThanOrEqual(near.paint + ROUNDING);
        expect(far.paintSea).toBeLessThanOrEqual(near.paintSea + ROUNDING);
      }),
    );
  });

  // Why this matters: at any camera distance the brightness lift must stay
  // between no change (1) and the middle-distance factor (1.5).
  it("stays between 1 and 1.5 at every distance", () => {
    fc.assert(
      fc.property(distanceM, (m) => {
        const gain = worldBrightnessAt(m);
        expect(gain).toBeGreaterThanOrEqual(1);
        expect(gain).toBeLessThanOrEqual(1.5);
      }),
    );
  });
});
