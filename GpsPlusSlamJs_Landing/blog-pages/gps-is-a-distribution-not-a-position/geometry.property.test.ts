import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { along, lengthOf, Lens, toGround, toPlan, V } from "./geometry";

// Why these tests matter: a finger may touch any pixel, at any size and place
// of the picture, and the person has to run to exactly that spot. The examples
// in `geometry.test.ts` try one lens; a mistake in a sign or a factor can hide
// behind the numbers of a single one.

const number = (min: number, max: number) =>
  fc.double({ min, max, noNaN: true });
const point = fc
  .tuple(number(-200, 200), number(-200, 200))
  .map(([x, y]) => V(x, y));
const lens = fc
  .tuple(number(1, 60), number(-2000, 2000), number(-2000, 2000))
  .map(([s, ox, oy]) => new Lens(s, ox, oy));

describe("the projection, for any place and any lens", () => {
  it("goes from the plan to the ground and back", () => {
    fc.assert(
      fc.property(point, (p) => {
        const back = toPlan(toGround(p));
        expect(back.x).toBeCloseTo(p.x, 9);
        expect(back.y).toBeCloseTo(p.y, 9);
      }),
    );
  });

  it("finds the place on the ground that a pixel shows", () => {
    fc.assert(
      fc.property(lens, point, (l, p) => {
        const back = l.ground(...l.at(p.x, p.y));
        expect(back.x).toBeCloseTo(p.x, 6);
        expect(back.y).toBeCloseTo(p.y, 6);
      }),
    );
  });

  it("draws a place of the plan where its place on the ground is", () => {
    fc.assert(
      fc.property(lens, point, number(0, 20), (l, p, z) => {
        const g = toGround(p);
        expect(l.atPlan(p, z)).toEqual(l.at(g.x, g.y, z));
      }),
    );
  });
});

describe("along, for any line", () => {
  it("never walks further than asked, and ends at the last point", () => {
    fc.assert(
      fc.property(
        fc.array(point, { minLength: 1, maxLength: 8 }),
        number(0, 1),
        (line, share) => {
          const d = share * lengthOf(line);
          const start = along(line, 0);
          const p = along(line, d);
          expect(Math.hypot(p.x - start.x, p.y - start.y)).toBeLessThanOrEqual(
            d + 1e-6,
          );
          expect(along(line, lengthOf(line) + 1)).toEqual(line.at(-1));
        },
      ),
    );
  });
});
