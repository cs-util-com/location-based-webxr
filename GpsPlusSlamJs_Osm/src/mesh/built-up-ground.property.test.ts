/**
 * Property tests for the built-up ground rule, on rasters of any size, the
 * ones smaller than the share's square included.
 */

import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  BUILT_UP_CELL_M,
  BUILT_UP_MIN_SHARE,
  coveredShares,
  builtShares,
  paintBuiltGround,
} from "./built-up-ground.js";

const TOWN = 7;

/** A raster of footprint cells, 0 or 1, with its size. */
const cellsArb = fc
  .record({
    width: fc.integer({ min: 1, max: 24 }),
    height: fc.integer({ min: 1, max: 24 }),
  })
  .chain(({ width, height }) =>
    fc.record({
      width: fc.constant(width),
      height: fc.constant(height),
      covered: coverArb(width * height),
    }),
  );

/** Sparse cover: around the threshold, where the rule has to decide. */
function coverArb(length: number): fc.Arbitrary<Uint8Array> {
  return fc
    .array(fc.integer({ min: 0, max: 9 }), {
      minLength: length,
      maxLength: length,
    })
    .map((a) => Uint8Array.from(a, (v) => (v === 0 ? 1 : 0)));
}

/** The plain mean over the square of `reach` around a cell, cut to the raster. */
function plainShare(
  covered: Uint8Array,
  size: { readonly width: number; readonly height: number },
  at: { readonly r: number; readonly c: number },
  reach: number,
): number {
  const square = [...covered].filter(
    (_, i) =>
      Math.abs(Math.floor(i / size.width) - at.r) <= reach &&
      Math.abs((i % size.width) - at.c) <= reach,
  );
  return square.reduce((total, v) => total + v, 0) / square.length;
}

describe("coveredShares (properties)", () => {
  // Why this test matters: the running sums index four corners cut to the
  // raster; a slip there shows only at some sizes, above all where the
  // square is larger than the whole raster.
  it("is the plain mean over each square, between 0 and 1", () => {
    fc.assert(
      fc.property(
        cellsArb,
        fc.integer({ min: 0, max: 30 }),
        ({ width, height, covered }, reach) => {
          const shares = coveredShares(covered, width, height, reach);
          shares.forEach((share, i) => {
            const at = { r: Math.floor(i / width), c: i % width };
            expect(share).toBeGreaterThanOrEqual(0);
            expect(share).toBeLessThanOrEqual(1);
            expect(share).toBeCloseTo(
              plainShare(covered, { width, height }, at, reach),
              5,
            );
          });
        },
      ),
      { numRuns: 60 },
    );
  });
});

describe("paintBuiltGround (properties)", () => {
  // Why this test matters: mapped land use always wins over the rule, and a
  // further building can only make ground more built up. (The interpolation
  // between cells is pinned by the town's edge in the example tests.)
  it("keeps every class, and never loses town to a further building", () => {
    const FINER = 4;
    fc.assert(
      fc.property(
        cellsArb.chain((cells) =>
          fc.record({
            cells: fc.constant(cells),
            more: coverArb(cells.covered.length),
            classes: fc
              .array(fc.constantFrom(0, 0, 3), {
                minLength: cells.covered.length * FINER * FINER,
                maxLength: cells.covered.length * FINER * FINER,
              })
              .map((a) => Uint8Array.from(a)),
          }),
        ),
        ({ cells, more, classes }) => {
          const size = { ...cells, texelM: BUILT_UP_CELL_M };
          const plan = {
            width: cells.width * FINER,
            height: cells.height * FINER,
            texelM: BUILT_UP_CELL_M / FINER,
          };
          const paint = (covered: Uint8Array): Uint8Array => {
            const out = classes.slice();
            paintBuiltGround(out, plan, builtShares(covered, size), {
              value: TOWN,
              minShare: BUILT_UP_MIN_SHARE,
              over: Uint8Array.of(1),
            });
            return out;
          };
          const few = paint(cells.covered);
          const many = paint(cells.covered.map((v, i) => v | (more[i] ?? 0)));
          const wrong = [...classes].findIndex((before, i) =>
            before === 0
              ? few[i] === TOWN && many[i] !== TOWN
              : few[i] !== before || many[i] !== before,
          );
          expect(wrong).toBe(-1);
        },
      ),
      { numRuns: 60 },
    );
  });
});
