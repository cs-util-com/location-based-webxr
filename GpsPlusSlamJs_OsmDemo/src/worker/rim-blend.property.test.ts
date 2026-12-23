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

/** A flat field whose rim steps by one offset per side, for the fade alone. */
interface Steps {
  readonly side: number;
  readonly spacingM: number;
  readonly bandM: number;
  /** West, east, south, north: the globe's height minus the field's. */
  readonly steps: readonly [number, number, number, number];
}

const step = fc.integer({ min: -48, max: 48 });

/**
 * Bands of 7 posts and more, where a fade with a kink bends more than the
 * smoothstep can, on grids wide enough that opposite bands do not meet: the
 * drawn ground is 11 km wide, its band 300 m.
 */
function stepsCase(steps: fc.Arbitrary<Steps["steps"]>): fc.Arbitrary<Steps> {
  return fc
    .record({
      half: fc.integer({ min: 15, max: 25 }),
      spacingM: fc.integer({ min: 12, max: 48 }),
      bandPosts: fc.double({ min: 7, max: 15, noNaN: true }),
      steps,
    })
    .map(({ half, spacingM, bandPosts, steps }) => ({
      side: half * 2 + 1,
      spacingM,
      bandM: bandPosts * spacingM,
      steps,
    }));
}

const evenSteps = stepsCase(step.map((all) => [all, all, all, all]));
const unevenSteps = stepsCase(fc.tuple(step, step, step, step));

/** How far each post moves, by row and column. */
function movesOf({ side, spacingM, bandM, steps }: Steps) {
  const [west, east, south, north] = steps;
  const extentM = ((side - 1) / 2) * spacingM;
  const field = fieldOf(side, extentM, new Array<number>(side * side).fill(0));
  const rim = [south, north, west, east].flatMap((offset) =>
    new Array<number>(side).fill(offset),
  );
  const { heights } = withRim(field, rim, bandM);
  return (row: number, col: number) => heights[row * side + col] ?? NaN;
}

/**
 * What the sides near a post allow: `largest`, the largest offset whose band
 * the post or its neighbours lie in; `apart`, how far two such offsets differ;
 * `cornerM`, the distance to the nearest corner.
 */
function facedNear(
  { side, spacingM, bandM, steps }: Steps,
  posts: readonly (readonly [row: number, col: number])[],
) {
  const faced = new Set<number>();
  let cornerM = Infinity;
  for (const [row, col] of posts) {
    const far = side - 1;
    const distances = [col, far - col, row, far - row].map((n) => n * spacingM);
    distances.forEach((distanceM, k) => {
      if (distanceM < bandM) faced.add(steps[k] ?? NaN);
    });
    const [west = NaN, east = NaN, south = NaN, north = NaN] = distances;
    cornerM = Math.min(
      cornerM,
      Math.hypot(Math.min(west, east), Math.min(south, north)),
    );
  }
  const values = [...faced];
  return {
    largest: Math.max(0, ...values.map(Math.abs)),
    apart: values.length ? Math.max(...values) - Math.min(...values) : 0,
    cornerM,
  };
}

/**
 * The steepest the share of one side changes near a corner, times the distance
 * to that corner: the largest 2xy^2/(x^2+y^2)^2, for weights that go by the
 * inverse square of the distance.
 */
const SHARE_SLOPE = 0.77;

/** Each inner post's row and column, off the border. */
function* innerPosts(side: number) {
  for (let row = 1; row < side - 1; row++)
    for (let col = 1; col < side - 1; col++) yield [row, col] as const;
}

const ALONG = [
  [0, 1],
  [1, 0],
] as const;

/** The first post whose bend along its row or column is more than allowed. */
function firstCrease(input: Steps): string | undefined {
  const { side, spacingM, bandM } = input;
  const move = movesOf(input);
  for (const [row, col] of innerPosts(side)) {
    for (const [down, right] of ALONG) {
      const before = [row - down, col - right] as const;
      const after = [row + down, col + right] as const;
      const bend = move(...before) - 2 * move(row, col) + move(...after);
      const near = facedNear(input, [before, [row, col], after]);
      const { largest, apart, cornerM } = near;
      // The smoothstep's own bend is at most 6 over the band squared; two
      // sides that differ add the bend of their shares, and twice the product
      // of the fade's and the shares' slopes.
      const allowed =
        spacingM ** 2 *
        ((6 * largest) / bandM ** 2 +
          (2 * 1.5 * SHARE_SLOPE * apart) / (bandM * cornerM) +
          (2 * apart) / cornerM ** 2);
      if (!(Math.abs(bend) <= allowed + TOLERANCE_M))
        return `${row}/${col}: ${bend} of ${allowed}`;
    }
  }
  return undefined;
}

/** The first pair of neighbours farther apart than the fade allows. */
function firstJump(input: Steps): string | undefined {
  const { side, spacingM, bandM } = input;
  const move = movesOf(input);
  for (const [row, col] of innerPosts(side)) {
    for (const [down, right] of ALONG) {
      for (const sign of [-1, 1]) {
        const next = [row + sign * down, col + sign * right] as const;
        const apartM = Math.abs(move(row, col) - move(...next));
        const near = facedNear(input, [[row, col], next]);
        const allowed =
          spacingM *
          ((1.5 * near.largest) / bandM +
            (SHARE_SLOPE * near.apart) / near.cornerM);
        if (!(apartM <= allowed + TOLERANCE_M))
          return `${row}/${col}: ${apartM} of ${allowed}`;
      }
    }
  }
  return undefined;
}

describe("withRim's fade, over any band and any steps", () => {
  it("bends nowhere more than the smoothstep over the band", () => {
    // Why this test matters: a crease is a jump of the slope between two posts,
    // which shows as an edge in the lit ground. The same step on all sides
    // leaves only the fade: it catches a straight fade (a crease at the band's
    // end) and one that follows the nearer side alone (a crease from each
    // corner inward, where the nearer side changes).
    fc.assert(
      fc.property(evenSteps, (input) => {
        expect(firstCrease(input)).toBeUndefined();
      }),
    );
  });

  it("bends no more than two different sides allow", () => {
    // Why this test matters: two sides with steps of their own, up to opposite
    // signs, must share a corner without a crease. It catches a side that
    // drops out of the mix at once at its band's end.
    fc.assert(
      fc.property(unevenSteps, (input) => {
        expect(firstCrease(input)).toBeUndefined();
      }),
    );
  });

  it("moves neighbours near a corner no more apart than the fade allows", () => {
    // Why this test matters: sides weighed alike instead of by the inverse
    // square of their distance jump by half their difference beside the rim
    // and at the band's end, which draws a step into the ground.
    fc.assert(
      fc.property(unevenSteps, (input) => {
        expect(firstJump(input)).toBeUndefined();
      }),
    );
  });
});
