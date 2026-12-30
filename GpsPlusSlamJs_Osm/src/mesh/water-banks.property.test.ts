import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { SHORE_REACH_M, WaterBanks } from "./water-banks.js";
import { pointToSegment } from "../spatial/segment-distance.js";

const at = fc.record({
  x: fc.double({ min: -60, max: 60, noNaN: true }),
  y: fc.double({ min: -60, max: 60, noNaN: true }),
});

/** A bank's length one way, and how far it leans: under 45 degrees. */
const long = fc.double({ min: 0.01, max: 90, noNaN: true });
const slope = fc.double({ min: -0.9, max: 0.9, noNaN: true });

describe("WaterBanks (properties)", () => {
  // Why this test matters: banks are looked up by square and in two steps; a
  // square left out is a piece of bank without foam that no example shows.
  it("agrees with asking every bank", () => {
    fc.assert(
      fc.property(
        fc.array(fc.tuple(at, long, slope, fc.boolean()), { maxLength: 12 }),
        fc.boolean(),
        at,
        (drawn, isSteep, p) => {
          const banks = new WaterBanks();
          // LAND IN THE EAST of steep ones, or in the north of flat ones: no two
          // of them face each other, and what does would be a seam and no bank.
          const all = drawn.map(([a, along, aside, isTurned]) => {
            const [x, y] = isSteep
              ? [aside * along, along]
              : [along, aside * along];
            const b = { x: a.x + x, y: a.y + y };
            return isTurned ? ([b, a] as const) : ([a, b] as const);
          });
          for (const [a, b] of all) {
            // North of a flat bank is east of it where it falls to the east.
            if (a.y === b.y) {
              banks.addLevel(Math.min(a.x, b.x), Math.max(a.x, b.x), a.y, true);
            } else banks.add(a, b, isSteep || a.x < b.x !== a.y < b.y);
          }
          const real = Math.min(
            SHORE_REACH_M,
            ...all.map(([a, b]) => pointToSegment(p, a, b)),
          );
          expect(banks.distanceM(p.x, p.y)).toBeCloseTo(real, 6);
        },
      ),
    );
  });
});
