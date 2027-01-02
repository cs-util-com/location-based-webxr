import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { FRAME, rectOf, wayOf } from "../test-utils/enu-features.js";
import { tuftsOf } from "../test-utils/tufts.js";
import { buildMeadowTufts } from "./meadow-tufts.js";

const metres = fc.integer({ min: -60, max: 60 });
const point = fc.tuple(metres, metres);
const green = fc.constantFrom<Record<string, string>>(
  { landuse: "grass" },
  { leisure: "park" },
  { landuse: "meadow" },
  { natural: "scrub" },
  {},
);

/** How far a point is from a piece of a line. */
function awayFrom(
  p: { readonly x: number; readonly y: number },
  [ax, ay]: readonly [number, number],
  [bx, by]: readonly [number, number],
): number {
  const [dx, dy] = [bx - ax, by - ay];
  const long = dx * dx + dy * dy;
  const t = long === 0 ? 0 : ((p.x - ax) * dx + (p.y - ay) * dy) / long;
  const on = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - ax - on * dx, p.y - ay - on * dy);
}

describe("buildMeadowTufts, for any lawn, road and house", () => {
  // WHY THIS TEST MATTERS: a tuft in a house, on a road or in the air is seen at
  // once, and streets and walls lie at every angle to the raster's squares.
  it("plants on the ground, off the road and out of the house, twice the same", () => {
    fc.assert(
      fc.property(
        green,
        fc.tuple(point, point),
        fc.integer({ min: 2, max: 12 }),
        fc.tuple(
          fc.integer({ min: 6, max: 50 }),
          fc.integer({ min: 6, max: 50 }),
        ),
        fc.double({ min: -0.3, max: 0.3, noNaN: true }),
        (tags, [a, b], widthM, [wide, deep], slope) => {
          const build = () =>
            tuftsOf(
              buildMeadowTufts(
                [
                  rectOf(1, tags, [160, 160]),
                  wayOf(2, { highway: "service", width: String(widthM) }, [
                    a,
                    b,
                  ]),
                  rectOf(3, { building: "yes" }, [wide, deep]),
                ],
                {
                  frame: FRAME,
                  box: { minX: -80, minY: -80, maxX: 80, maxY: 80 },
                  centre: { x: 0, y: 0 },
                  groundHeightM: (at) => 100 + slope * FRAME.toEnu(at).x,
                },
              ),
            );
          const tufts = build();
          for (const t of tufts) {
            expect(Number.isFinite(t.x + t.y + t.h + t.size)).toBe(true);
            // A 256th of a block east, on the steepest slope, and the unit of height.
            expect(Math.abs(t.h - 100 - slope * t.x)).toBeLessThan(0.07);
            expect(awayFrom(t, a, b)).toBeGreaterThan(widthM / 2);
            expect(Math.abs(t.x) < wide / 2 && Math.abs(t.y) < deep / 2).toBe(
              false,
            );
          }
          expect(build()).toEqual(tufts);
        },
      ),
      { numRuns: 40 },
    );
  });
});
