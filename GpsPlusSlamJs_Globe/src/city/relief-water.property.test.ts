import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { cityWaterRim } from "./relief-water.js";

describe("cityWaterRim (properties)", () => {
  // Why this test matters: the water's surface throws on a rim that is not
  // 0 < fade < lean, and in the editor that throw holds off the whole city.
  it("is a rim the water takes at any height, and never narrows upwards", () => {
    const height = fc.double({ min: -1e4, max: 1e8, noNaN: true });
    fc.assert(
      fc.property(height, height, (a, b) => {
        const low = cityWaterRim(Math.min(a, b));
        const high = cityWaterRim(Math.max(a, b));
        expect(low.fadeM).toBeGreaterThan(0);
        expect(low.leanM).toBeGreaterThan(low.fadeM);
        expect(high.fadeM).toBeGreaterThanOrEqual(low.fadeM);
        expect(high.leanM).toBeGreaterThanOrEqual(low.leanM);
      }),
    );
  });
});
