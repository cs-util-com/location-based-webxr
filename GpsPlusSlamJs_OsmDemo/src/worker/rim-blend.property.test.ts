/**
 * The rim blend's promises over any grid, any rim and any band: exact on the
 * rim, untouched a band inside, no post moved past the offsets it faces, shape
 * and datum kept.
 *
 * Why these tests matter: the example tests use one smooth field. Steps of
 * tens of metres, opposite signs on two sides of a corner, and grids only a few
 * posts wide are where a weighted blend overshoots or leaks inward, and where
 * a corner post could take the wrong side's height.
 */

import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { gridOffsets, type HeightfieldData } from "osm-h3";

import { withRim } from "./rim-blend.js";

interface Case {
  readonly field: HeightfieldData;
  /** One height per post of the field, of which the border is the rim. */
  readonly globe: readonly number[];
  readonly bandM: number;
}

const height = fc.double({ min: 300, max: 700, noNaN: true });

const blendCase: fc.Arbitrary<Case> = fc
  .record({
    side: fc.integer({ min: 3, max: 40 }),
    spacingM: fc.integer({ min: 12, max: 48 }),
    bandM: fc.integer({ min: 20, max: 600 }),
  })
  .chain(({ side, spacingM, bandM }) =>
    fc
      .record({
        own: fc.array(height, {
          minLength: side * side,
          maxLength: side * side,
        }),
        globe: fc.array(height, {
          minLength: side * side,
          maxLength: side * side,
        }),
      })
      .map(({ own, globe }) => ({
        field: fieldOf(side, ((side - 1) / 2) * spacingM, own),
        globe,
        bandM,
      })),
  );

function fieldOf(
  side: number,
  extentM: number,
  heights: readonly number[],
): HeightfieldData {
  return {
    heights: Float32Array.from(heights),
    side,
    extentM,
    centreEnu: { x: 0, y: 0 },
    datum: 450,
    hasData: true,
    missing: 0,
    total: side * side,
    reliefM: 400,
    nearReliefM: 400,
  };
}

/** The border posts of `globe`, in the rim's order: south, north, west, east. */
function rimOf(side: number, globe: readonly number[]): number[] {
  const last = side - 1;
  const at = (row: number, col: number) => globe[row * side + col] ?? NaN;
  const along = (post: (k: number) => number) =>
    Array.from({ length: side }, (_, k) => post(k));
  return [
    ...along((k) => at(0, k)),
    ...along((k) => at(last, k)),
    ...along((k) => at(k, 0)),
    ...along((k) => at(k, last)),
  ];
}

/** Each post, with its distance to the nearest side and the offsets it faces. */
function* posts({ field, globe }: Case) {
  const { side } = field;
  const last = side - 1;
  const lines = gridOffsets(field);
  const offset = (row: number, col: number) => {
    const i = row * side + col;
    return (globe[i] ?? NaN) - (field.heights[i] ?? NaN);
  };
  for (let row = 0; row <= last; row++) {
    for (let col = 0; col <= last; col++) {
      const x = lines[col] ?? NaN;
      const y = lines[row] ?? NaN;
      yield {
        i: row * side + col,
        fromRimM: field.extentM - Math.max(Math.abs(x), Math.abs(y)),
        faced: [
          offset(row, 0),
          offset(row, last),
          offset(0, col),
          offset(last, col),
        ],
      };
    }
  }
}

/** Float32 heights near 700 m carry about 0.06 mm; this leaves room. */
const TOLERANCE_M = 1e-3;

describe("withRim, over any grid, rim and band", () => {
  it("puts every border post at the globe's height", () => {
    // Why this test matters: a corner post is on two sides; it must take the
    // globe's height there, not a mix of the two sides' offsets.
    fc.assert(
      fc.property(blendCase, (input) => {
        const { field, globe, bandM } = input;
        const blended = withRim(field, rimOf(field.side, globe), bandM);
        for (const { i, fromRimM } of posts(input)) {
          if (fromRimM > 0) continue;
          const off = Math.abs((blended.heights[i] ?? NaN) - (globe[i] ?? NaN));
          expect(off).toBeLessThan(TOLERANCE_M);
        }
      }),
    );
  });

  it("keeps every post a band or more inside exactly", () => {
    // Why this test matters: the ground where the city stands must not move;
    // a blend that leaks past its band would lift buildings far inside.
    fc.assert(
      fc.property(blendCase, (input) => {
        const { field, globe, bandM } = input;
        const blended = withRim(field, rimOf(field.side, globe), bandM);
        for (const { i, fromRimM } of posts(input)) {
          if (fromRimM < bandM) continue;
          expect(blended.heights[i]).toBe(field.heights[i]);
        }
      }),
    );
  });

  it("moves no post past the offsets it faces", () => {
    // Why this test matters: with steps of opposite sign on two sides of a
    // corner, a weighted blend that overshoots draws a bump or a pit that is
    // in neither surface.
    fc.assert(
      fc.property(blendCase, (input) => {
        const { field, globe, bandM } = input;
        const blended = withRim(field, rimOf(field.side, globe), bandM);
        for (const { i, faced } of posts(input)) {
          const move = (blended.heights[i] ?? NaN) - (field.heights[i] ?? NaN);
          expect(move).toBeGreaterThanOrEqual(
            Math.min(0, ...faced) - TOLERANCE_M,
          );
          expect(move).toBeLessThanOrEqual(Math.max(0, ...faced) + TOLERANCE_M);
        }
      }),
    );
  });

  it("keeps shape and datum and leaves its input alone", () => {
    // Why this test matters: the held grid is shared with the cache that every
    // building, road and tree reads; a changed input would move them unseen.
    fc.assert(
      fc.property(blendCase, ({ field, globe, bandM }) => {
        const before = Float32Array.from(field.heights);
        const blended = withRim(field, rimOf(field.side, globe), bandM);
        expect(blended.side).toBe(field.side);
        expect(blended.extentM).toBe(field.extentM);
        expect(blended.datum).toBe(field.datum);
        expect(blended.heights).toHaveLength(field.heights.length);
        expect(field.heights).toEqual(before);
      }),
    );
  });
});
