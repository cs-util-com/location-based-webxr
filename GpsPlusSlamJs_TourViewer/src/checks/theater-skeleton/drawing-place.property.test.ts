import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { feetOf, placeOver } from "./drawing-place";

const between = (min: number, max: number) =>
  fc.double({ min, max, noNaN: true });

const CELL = { width: 300, height: 400 };
const MIDDLE = CELL.width / 2;
const FEET = feetOf(CELL);
/** The figure of the first drawing, around the middle of its cell. */
const BOX = { x: 90, y: 60, w: 120, h: FEET - 60 };

const cases = fc.record({
  size: fc.record({
    width: fc.integer({ min: 80, max: 700 }),
    height: fc.integer({ min: 80, max: 700 }),
  }),
  scale: between(0.5, 2.5),
  fit: fc.record({
    size: between(0.9, 1.1),
    right: between(-20, 20),
    up: between(-20, 20),
  }),
  further: fc.record({
    left: between(0, 60),
    right: between(0, 60),
    top: between(0, 60),
    bottom: between(0, 30),
  }),
});
type Case = typeof cases extends fc.Arbitrary<infer T> ? T : never;

/** Where a spot of the first cell is in the other picture, if that is the
 *  first one smaller by its scale and its fit, and moved away by the fit. */
const inOther = (
  { size, scale, fit }: Case,
  x: number,
  y: number,
): [number, number] => [
  size.width / 2 + (x - MIDDLE - fit.right) / (scale * fit.size),
  feetOf(size) + (y - FEET + fit.up) / (scale * fit.size),
];

const placed = (one: Case) => {
  const { further, size, scale, fit } = one;
  const [left, top] = inOther(one, BOX.x - further.left, BOX.y - further.top);
  const [right, bottom] = inOther(
    one,
    BOX.x + BOX.w + further.right,
    BOX.y + BOX.h + further.bottom,
  );
  const edges = { left, top, right, bottom };
  return placeOver(CELL, BOX, { size, edges, scale }, fit);
};

describe("placeOver", () => {
  // Why this test matters: with a wrong sign or a scale that is not undone the
  // figure jumps the moment its strike, cast or guard takes over.
  it("lays every spot of a drawing on the same spot of the first one", () => {
    fc.assert(
      fc.property(cases, between(0, 300), between(0, 400), (one, x, y) => {
        const { canvas, at, frame } = placed(one);
        const [ox, oy] = inOther(one, x, y);
        const seenX = at.x + (ox / one.size.width) * at.width;
        const seenY = at.y + (oy / one.size.height) * at.height;
        // The middle stays, and `above` is what the box is lower by.
        expect(seenX - canvas.width / 2).toBeCloseTo(x - MIDDLE, 6);
        expect(seenY - frame.above * BOX.h).toBeCloseTo(y - BOX.y, 6);
      }),
    );
  });

  // Why this test matters: a weapon that reaches out would be cut off, and a
  // frame larger than its picture would make the figure shrink.
  it("holds the whole drawing and no more than a pixel around it", () => {
    fc.assert(
      fc.property(cases, (one) => {
        const { left, right, top, bottom } = one.further;
        const { canvas, frame } = placed(one);
        const near = (value: number, least: number) => {
          expect(value).toBeGreaterThanOrEqual(least - 1e-6);
          expect(value).toBeLessThan(least + 1 + 1e-6);
        };
        near(canvas.width / 2, BOX.w / 2 + Math.max(left, right));
        near(frame.above * BOX.h, top);
        near(frame.under * BOX.h, bottom);
        expect(frame.high * BOX.h).toBeCloseTo(canvas.height, 6);
        expect(canvas.height / BOX.h).toBeCloseTo(
          1 + frame.above + frame.under,
          6,
        );
      }),
    );
  });
});
