/**
 * The range of sun heights over which the painted light leaves.
 *
 * WHY THESE TESTS MATTER. Painted is the light a visitor meets first. Its
 * hand-over decides whether an evening fades or drops to near black within
 * minutes, and how long a winter day looks like a day. The link key lets two
 * ranges be compared on a phone, so a mistyped one must say so and change
 * nothing rather than draw a third look.
 */

import fc from "fast-check";
import { describe, expect, it, vi } from "vitest";

import {
  isPaintedEvening,
  PAINTED_EVENING,
  paintedWeightAt,
  parsePaintedEvening,
} from "./painted-evening.js";

describe("paintedWeightAt", () => {
  // WHY: both ends must be exact: above the range the dialog's values are
  // drawn as shown, below it the evening is today's light with no rest of
  // the bright one.
  it("is 1 from the high end up, 0 from the low end down, linear between", () => {
    const range = { highDeg: 10, lowDeg: 4 };
    expect(paintedWeightAt(90, range)).toBe(1);
    expect(paintedWeightAt(10, range)).toBe(1);
    expect(paintedWeightAt(7, range)).toBeCloseTo(0.5, 12);
    expect(paintedWeightAt(4, range)).toBe(0);
    expect(paintedWeightAt(-90, range)).toBe(0);
  });

  // WHY: a low sun still draws a day here; a range that started and ended
  // like the day look's (9 to 6) loses most of the light within 3 degrees.
  it("still draws mostly the painted light at 9 degrees by default", () => {
    expect(paintedWeightAt(9)).toBeGreaterThan(0.5);
    expect(PAINTED_EVENING.highDeg - PAINTED_EVENING.lowDeg).toBeGreaterThan(6);
  });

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
    );
  });

  it("refuses an elevation that is not finite", () => {
    for (const bad of [Number.NaN, Infinity, -Infinity]) {
      expect(() => paintedWeightAt(bad)).toThrow(RangeError);
    }
  });
});

describe("parsePaintedEvening (?paintevening=)", () => {
  it("reads two degrees, high then low, and nothing from an absent key", () => {
    const warn = vi.fn();
    expect(parsePaintedEvening("12,3", warn)).toEqual({
      highDeg: 12,
      lowDeg: 3,
    });
    expect(parsePaintedEvening(" 9.5 , -1 ", warn)).toEqual({
      highDeg: 9.5,
      lowDeg: -1,
    });
    expect(parsePaintedEvening(null, warn)).toBeUndefined();
    expect(warn).not.toHaveBeenCalled();
  });

  // WHY: one warning, so a phone comparison with a typo is noticed, and no
  // value, so the page keeps its own range.
  it("ignores anything else with one warning", () => {
    for (const bad of [
      "",
      "12",
      "12,",
      ",3",
      "12,3,1",
      "3,12",
      "6,6",
      "a,b",
      "NaN,3",
      "Infinity,3",
      "91,3",
      "12,-91",
    ]) {
      const warn = vi.fn();
      expect(parsePaintedEvening(bad, warn), bad).toBeUndefined();
      expect(warn, bad).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0]![0]).toContain("paintevening");
    }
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
    );
  });
});
