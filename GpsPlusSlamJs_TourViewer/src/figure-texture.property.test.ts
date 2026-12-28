/**
 * Why this test matters: the colours are filled in place, row by row and then
 * from row to row. A slip in an index would smear one part of a figure over
 * another, which pictures of one row or one column do not show.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { bleedColours } from "./figure-texture";

const TRUSTED = 48;
const picture = fc
  .record({
    width: fc.integer({ min: 1, max: 7 }),
    height: fc.integer({ min: 1, max: 7 }),
  })
  .chain(({ width, height }) =>
    fc
      .array(fc.constantFrom(0, 3, TRUSTED - 1, TRUSTED, 255), {
        minLength: width * height,
        maxLength: width * height,
      })
      .map((alphas) => ({ width, height, alphas })),
  );

describe("the colours under a soft edge, in any picture", () => {
  it("come from the nearest row with a colour, and there from the nearest pixel", () => {
    fc.assert(
      fc.property(picture, ({ width, height, alphas }) => {
        // Every pixel's colour is its own place, so one sees where it is from.
        const data = new Uint8ClampedArray(
          alphas.flatMap((a, i) => [i % width, Math.floor(i / width), 7, a]),
        );
        const before = data.slice();
        bleedColours({ data, width, height });
        const isTrusted = (x: number, y: number): boolean =>
          alphas[y * width + x]! >= TRUSTED;
        const places = alphas.map((_, i) => ({
          x: i % width,
          y: Math.floor(i / width),
        }));
        const sources = places.filter(({ x, y }) => isTrusted(x, y));
        if (sources.length === 0) {
          expect(data).toEqual(before);
          return;
        }
        for (const [i, { x, y }] of places.entries()) {
          const [fromX, fromY, blue, alpha] = data.slice(i * 4, i * 4 + 4);
          expect([blue, alpha]).toEqual([7, alphas[i]]);
          expect(isTrusted(fromX!, fromY!)).toBe(true);
          const rows = sources.map((s) => Math.abs(s.y - y));
          expect(Math.abs(fromY! - y)).toBe(Math.min(...rows));
          const inRow = sources.filter((s) => s.y === fromY);
          const gaps = inRow.map((s) => Math.abs(s.x - x));
          expect(Math.abs(fromX! - x)).toBe(Math.min(...gaps));
        }
      }),
    );
  });
});
