import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { groundHollows } from "./hollows.js";

/** A grid of 10 m posts with the heights of `at`. */
function grid(side: number, at: (x: number, y: number) => number) {
  const half = ((side - 1) * 10) / 2;
  const lines = Array.from({ length: side }, (_, i) => i * 10 - half);
  return {
    side,
    lines,
    heights: lines.flatMap((y) => lines.map((x) => at(x, y))),
  };
}
const middle = (side: number) => ((side * side) / 2) | 0;

describe("groundHollows", () => {
  // Why this test matters: a slope is no hollow. If the tilt counted, one side
  // of every hill would be lush and the other dry.
  it("is 0 on level and on evenly sloping ground", () => {
    for (const tilt of [0, 0.5]) {
      const hollows = groundHollows(grid(21, (x, y) => tilt * (x + 2 * y)));
      expect(hollows[middle(21)]).toBe(0);
    }
  });

  it("is above 0 in a dip and below 0 on a hump", () => {
    const dip = groundHollows(grid(21, (x, y) => (x * x + y * y) / 500));
    const hump = groundHollows(grid(21, (x, y) => -(x * x + y * y) / 500));
    expect(dip[middle(21)]).toBeGreaterThan(60);
    expect(hump[middle(21)]).toBe(-dip[middle(21)]!);
  });

  // Why this test matters: the ground has a fine middle and a coarse ring; a
  // jump of the value where they meet would draw the square on the meadow.
  it("says the same of one dip on a fine and on a coarse grid", () => {
    const at = (x: number, y: number) => (x * x + y * y) / 900;
    const coarse = { side: 9, lines: [-4, -3, -2, -1, 0, 1, 2, 3, 4] };
    const lines = coarse.lines.map((i) => i * 48);
    const heights = lines.flatMap((y) => lines.map((x) => at(x, y)));
    const wide = groundHollows({ side: 9, lines, heights });
    const fine = groundHollows(grid(21, at));
    expect(Math.abs(wide[middle(9)]! - fine[middle(21)]!)).toBeLessThan(6);
  });

  it("holds for any heights, a grid of one post included", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 12 }),
        fc.double({ min: -9000, max: 9000, noNaN: true }),
        (side, scale) => {
          const out = groundHollows(
            grid(side, (x, y) => Math.sin(x * 12.9 + y * 78.2) * scale),
          );
          expect(out).toHaveLength(side * side);
          for (const value of out) {
            expect(Math.abs(value)).toBeLessThanOrEqual(127);
          }
        },
      ),
    );
  });
});
