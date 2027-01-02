import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { groundHollows } from "./ground-hollows.js";

/** A grid of `side` posts over `extentM` to each side, heights by east, north. */
function fieldOf(
  side: number,
  extentM: number,
  height: (x: number, y: number) => number,
  fine?: { side: number; extentM: number },
) {
  const lines: number[] = [];
  if (fine === undefined) {
    for (let i = 0; i < side; i++)
      lines.push((i / (side - 1)) * 2 * extentM - extentM);
  } else {
    const pad = (side - fine.side) / 2;
    const coarse = (extentM - fine.extentM) / pad;
    for (let i = 0; i < pad; i++) lines.push(i * coarse - extentM);
    for (let i = 0; i < fine.side; i++)
      lines.push((i / (fine.side - 1)) * 2 * fine.extentM - fine.extentM);
    for (let i = 1; i <= pad; i++) lines.push(fine.extentM + i * coarse);
  }
  const heights = new Float32Array(side * side);
  lines.forEach((y, row) =>
    lines.forEach((x, col) => {
      heights[row * side + col] = height(x, y);
    }),
  );
  return { heights, side, extentM, ...(fine ? { fine } : {}) };
}

const middle = (side: number) => ((side * side - 1) / 2) | 0;

describe("groundHollows", () => {
  // Why this matters: the sign decides which is dark. Swapped, hills would
  // look like pits.
  it("is above 0 in a hollow and under 0 on a ridge", () => {
    const bowl = fieldOf(51, 600, (x, y) => (x * x + y * y) / 1500);
    const hill = fieldOf(51, 600, (x, y) => -(x * x + y * y) / 1500);
    expect(groundHollows(bowl)[middle(51)]).toBeGreaterThan(30);
    expect(groundHollows(hill)[middle(51)]).toBeLessThan(-30);
  });

  // Why this matters: the mesh is written from the north, the heights from
  // the south. Mixed up, every valley would be shaded on the far side.
  it("is in the order of the mesh, the north first", () => {
    const pit = fieldOf(
      51,
      600,
      (x, y) => -4 * Math.exp(-((x - 240) ** 2 + (y - 360) ** 2) / 5000),
    );
    const out = groundHollows(pit);
    const at = out.indexOf(Math.max(...out));
    expect([Math.floor(at / 51), at % 51]).toEqual([10, 35]);
  });

  // Why this matters: the ground's grid changes its spacing in a square around
  // the city. A mean of posts leans there, and the square would show as a line.
  it("is 0 on every even slope, also where the spacing changes", () => {
    fc.assert(
      fc.property(
        fc.double({ min: -1, max: 1, noNaN: true }),
        fc.double({ min: -1, max: 1, noNaN: true }),
        (a, b) => {
          const field = fieldOf(61, 816, (x, y) => a * x + b * y + 300, {
            side: 41,
            extentM: 240,
          });
          expect(groundHollows(field).every((v) => v === 0)).toBe(true);
        },
      ),
      { numRuns: 30 },
    );
  });

  // Why this matters: outside the edge nothing is known, and the land around
  // has no shade of its own; a shaded edge would be a visible square.
  it("falls to 0 at the edge", () => {
    const side = 41;
    const out = groundHollows(
      fieldOf(side, 480, (x, y) => (x * x + y * y) / 500),
    );
    for (let i = 0; i < side; i++) {
      for (const at of [
        i,
        i * side,
        i * side + side - 1,
        (side - 1) * side + i,
      ])
        expect(Math.abs(out[at]!)).toBe(0);
    }
  });

  // Why this matters: a hole in the height data must not draw a black spot.
  it("is in range, and the same twice, for any heights", () => {
    fc.assert(
      fc.property(
        fc.array(fc.float({ min: -500, max: 9000 }), {
          minLength: 81,
          maxLength: 81,
        }),
        (list) => {
          const field = {
            heights: Float32Array.from(list),
            side: 9,
            extentM: 48,
          };
          const out = groundHollows(field);
          expect(out.every((v) => v >= -127 && v <= 127)).toBe(true);
          expect(groundHollows(field)).toEqual(out);
        },
      ),
    );
    const holed = fieldOf(9, 48, () => 5);
    holed.heights[40] = Number.NaN;
    expect(groundHollows(holed).every((v) => v === 0)).toBe(true);
  });

  // Why this matters: heights and grid come from two messages; a mismatch
  // would read outside the array without a word.
  it("refuses heights that do not fill the grid", () => {
    expect(() =>
      groundHollows({ heights: new Float32Array(8), side: 3, extentM: 10 }),
    ).toThrow(RangeError);
    expect(
      groundHollows({ heights: new Float32Array(0), side: 0, extentM: 0 }),
    ).toHaveLength(0);
  });
});
