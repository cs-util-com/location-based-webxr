/**
 * Properties of the painted light's evening range.
 *
 * WHY THESE TESTS MATTER. A link can name any range and the sun can stand at
 * any height, so the weight's bounds and the link's check must hold for all
 * of them, not only for the shipped range.
 */

import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  isPaintedEvening,
  paintedWeightAt,
  parsePaintedEvening,
} from "./painted-evening.js";

describe("the painted evening range", () => {
  // WHY: whatever range a link names, the light may only fall with the sun;
  // a weight outside [0, 1] throws in the light's mix and blanks the page.
  it("stays in [0, 1] and never rises as the sun sinks, for any range", () => {
    const deg = fc.double({ min: -90, max: 90, noNaN: true });
    fc.assert(
      fc.property(deg, deg, deg, deg, (a, b, p, q) => {
        fc.pre(a !== b);
        const range = { highDeg: Math.max(a, b), lowDeg: Math.min(a, b) };
        const low = paintedWeightAt(Math.min(p, q), range);
        const high = paintedWeightAt(Math.max(p, q), range);
        expect(low).toBeGreaterThanOrEqual(0);
        expect(high).toBeLessThanOrEqual(1);
        expect(low).toBeLessThanOrEqual(high);
      }),
      { seed: 42 },
    );
  });

  // WHY: a link is how a range is tried on a phone. Every pair of sun
  // heights has to arrive as written, and the same pair the wrong way round
  // must be refused: the store's check would throw on it.
  it("reads every valid range from a link, and refuses it swapped", () => {
    // `+ 0` turns -0 into 0: a link's text has no negative zero.
    const deg = fc
      .double({ min: -90, max: 90, noNaN: true })
      .map((value) => value + 0);
    fc.assert(
      fc.property(deg, deg, (a, b) => {
        fc.pre(a !== b);
        const range = { highDeg: Math.max(a, b), lowDeg: Math.min(a, b) };
        const read = (first: number, second: number) =>
          parsePaintedEvening(`${first},${second}`, () => undefined);
        expect(read(range.highDeg, range.lowDeg)).toEqual(range);
        expect(isPaintedEvening(range)).toBe(true);
        expect(read(range.lowDeg, range.highDeg)).toBeUndefined();
      }),
      { seed: 42 },
    );
  });
});
