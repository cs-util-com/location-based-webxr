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

  // WHY: the store refuses what this check refuses, so any range it reads
  // from any text must pass it.
  it("only ever returns a range the check accepts", () => {
    const part = fc.oneof(
      fc.string(),
      fc.double().map(String),
      fc.integer({ min: -100, max: 100 }).map(String),
    );
    fc.assert(
      fc.property(fc.array(part, { maxLength: 4 }), (parts) => {
        const got = parsePaintedEvening(parts.join(","), () => undefined);
        expect(got === undefined || isPaintedEvening(got)).toBe(true);
      }),
      { seed: 42 },
    );
  });
});
