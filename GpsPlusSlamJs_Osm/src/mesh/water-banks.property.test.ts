import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { SHORE_REACH_M, WaterBanks } from "./water-banks.js";
import { pointToSegment } from "../spatial/segment-distance.js";

const at = fc.record({
  x: fc.double({ min: -60, max: 60, noNaN: true }),
  y: fc.double({ min: -60, max: 60, noNaN: true }),
});

describe("WaterBanks (properties)", () => {
  // Why this test matters: banks are looked up by square and in two steps; a
  // square left out is a piece of bank without foam that no example shows.
  it("agrees with asking every bank", () => {
    fc.assert(
      fc.property(
        fc.array(fc.tuple(at, at), { maxLength: 12 }),
        at,
        (all, p) => {
          const banks = new WaterBanks();
          // The land in the east for all: no two of them are a seam.
          for (const [a, b] of all) banks.add(a, b, true);
          const long = all.filter(
            ([a, b]) => Math.hypot(a.x - b.x, a.y - b.y) >= 1e-6,
          );
          const facing = long.some(([a, b]) => Math.abs(a.y - b.y) < 1);
          fc.pre(!facing);
          const real = Math.min(
            SHORE_REACH_M,
            ...long.map(([a, b]) => pointToSegment(p, a, b)),
          );
          expect(banks.distanceM(p.x, p.y)).toBeCloseTo(real, 6);
        },
      ),
    );
  });
});
