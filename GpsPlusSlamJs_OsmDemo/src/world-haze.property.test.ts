/**
 * Why this test matters: the camera stands at any height, also below the sea.
 * A share outside its range draws more air than there is or takes light away,
 * and one that jumps blinks under a steady zoom.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { hazeShareAt } from "./world-haze.js";

describe("the haze's share at any height", () => {
  it("stays between a fifth and the whole, without a jump", () => {
    const heightM = fc.oneof(
      fc.double({ min: -500, max: 0, noNaN: true }),
      fc.double({ min: 0, max: 8, noNaN: true }).map((power) => 10 ** power),
    );
    fc.assert(
      fc.property(heightM, (m) => {
        const share = hazeShareAt(m);
        expect(share).toBeGreaterThanOrEqual(0.2 - 1e-9);
        expect(share).toBeLessThanOrEqual(1 + 1e-9);
        // One turn of the wheel.
        expect(Math.abs(hazeShareAt(m / 0.95) - share)).toBeLessThan(0.05);
      }),
    );
  });
});
