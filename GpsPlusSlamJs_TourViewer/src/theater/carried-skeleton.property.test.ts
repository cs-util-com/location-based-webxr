/**
 * Why these tests matter: a drawing is left out and taken in again, and a sheet
 * is cut anew many times. A point that comes back a little beside its spot each
 * time ends up beside the figure, and no single step shows it.
 */
import fc from "fast-check";
import { expect, it } from "vitest";
import { madeSkeleton } from "../test-support/made-skeleton";
import {
  carried,
  restOfOldEdge,
  type Rest,
  type SheetBox,
} from "./carried-skeleton";
import {
  plainHeld,
  POINTS,
  spotsOf,
  withHeld,
  type Skeleton,
  type Spot,
} from "./skeleton";

const between = (min: number, max: number) =>
  fc.double({ min, max, noNaN: true });
/** Feet below the crown. A resting drawing is at least a tenth of its picture. */
const rest: fc.Arbitrary<Rest> = fc
  .record({
    crown: between(0, 0.9),
    share: between(0, 1),
    middle: between(-1, 1),
  })
  .map(({ crown, share, middle }) => ({
    ...{ crown, middle },
    feet: crown + 0.1 + share * (0.9 - crown),
  }));
/** Of a drawing in its sheet, with its last column and row. */
const box: fc.Arbitrary<SheetBox> = fc
  .record({
    x0: fc.nat(4000),
    y0: fc.nat(4000),
    wide: fc.integer({ min: 8, max: 1000 }),
    high: fc.integer({ min: 40, max: 1000 }),
  })
  .map(({ x0, y0, wide, high }) => ({
    ...{ x0, y0, x1: x0 + wide - 1, y1: y0 + high - 1 },
  }));
/** Points anywhere in the picture, and something in one hand. */
const skeleton: fc.Arbitrary<Skeleton> = fc
  .array(fc.tuple(between(-1, 1), between(0, 1)), {
    minLength: POINTS.length,
    maxLength: POINTS.length,
  })
  .map((spots) => {
    const points = Object.fromEntries(
      POINTS.map((name, i): [string, Spot] => [name, spots[i]!]),
    ) as unknown as Skeleton["points"];
    const bare = { ...madeSkeleton(), points };
    return withHeld(bare, "R", plainHeld(bare, "R"));
  });

/** Of the figure's height: far below what an eye can see. */
const TINY = 1e-6;

/** The widest gap between a spot of the one and the same spot of the other;
 *  endless when they do not have the same spots. */
function widestGap(one: Skeleton, other: Skeleton): number {
  const wanted = spotsOf(other);
  const spots = spotsOf(one);
  if (spots.size !== wanted.size) return Infinity;
  const gaps = [...spots].map(([name, [x, y]]) => {
    const spot = wanted.get(name);
    return spot ? Math.hypot(x - spot[0], y - spot[1]) : Infinity;
  });
  return Math.max(...gaps);
}

it("the way to another edge and back gives every spot again", () => {
  fc.assert(
    fc.property(skeleton, rest, rest, (given, a, b) => {
      const back = carried(carried(given, a, b), b, a);
      expect(widestGap(back, given)).toBeLessThan(TINY);
    }),
  );
});

it("a way over a third edge ends where the straight one does", () => {
  fc.assert(
    fc.property(skeleton, rest, rest, rest, (given, a, b, c) => {
      const round = carried(carried(given, a, b), b, c);
      const straight = carried(given, a, c);
      expect(widestGap(round, straight)).toBeLessThan(TINY);
    }),
  );
});

/** Where a pixel of the sheet is in the picture, for a drawing that is at `at`
 *  in the sheet and stands in the picture as `rest` says. */
function inPicture(
  { crown, feet, middle }: Rest,
  { x0, x1, y0, y1 }: SheetBox,
  [x, y]: Spot,
): Spot {
  const scale = (feet - crown) / (y1 + 1 - y0);
  return [middle + (x - (x0 + x1 + 1) / 2) * scale, crown + (y - y0) * scale];
}

// Why: nothing of a body moves in its sheet when that is cut anew, and that is
// all that tells where the points of the older cut belong.
it("a pixel of the sheet is at one place, from the older edge and the new one", () => {
  const pixel = fc.tuple(between(0, 5000), between(0, 5000));
  fc.assert(
    fc.property(rest, box, box, pixel, (to, now, before, at) => {
      const old = restOfOldEdge(to, now, before);
      const wanted = inPicture(to, now, at);
      const found = inPicture(old, before, at);
      // A pixel can be many heights of the figure away from it.
      const size = 1 + Math.hypot(...wanted);
      expect(Math.abs(found[0] - wanted[0])).toBeLessThan(TINY * size);
      expect(Math.abs(found[1] - wanted[1])).toBeLessThan(TINY * size);
    }),
  );
});
