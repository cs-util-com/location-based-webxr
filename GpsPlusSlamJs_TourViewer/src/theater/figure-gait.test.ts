/**
 * Why these tests matter: a walk with chance in it is only believable when it
 * is the same at each look at one moment, and when the steps never run
 * backwards. Both would be seen as a jerk.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  footfallAt,
  gaitAt,
  HEAVY,
  PLAIN,
  seedOf,
  STANCE,
  stridesAt,
} from "./figure-gait";

const seeds = fc.integer({ min: 0, max: 99_999 });
const seconds = fc.double({ min: 0, max: 5_000, noNaN: true });

describe("the pace", () => {
  // Why: the pace wanders. If it went back, the feet would go back with it.
  it("never runs backwards, however uneven it is", () => {
    fc.assert(
      fc.property(
        ...([seeds, seconds] as const),
        fc.double({ min: 0, max: 2, noNaN: true }),
        (seed, from, uneven) => {
          const style = { weight: "drifting", uneven } as const;
          let before = -Infinity;
          for (let n = 0; n < 1000; n++) {
            const now = stridesAt(seed, from + n * 0.1, style);
            if (!(now > before)) expect.fail(`back after ${from + n * 0.1} s`);
            before = now;
          }
        },
      ),
    );
  });
});

describe("chance", () => {
  // Why: two copies of one character, or the same frame drawn again, must show
  // the same step, whatever was asked for before.
  it("is the same for one seed and moment, and another for each character", () => {
    const at = (seed: number, strides: number) => [
      gaitAt(seed, strides),
      footfallAt(seed, strides, 0),
      footfallAt(seed, strides, 1),
    ];
    const first = at(seedOf("Ada"), 7.3);
    at(seedOf("Ada"), 2.1);
    at(seedOf("Bo"), 7.3);
    expect(at(seedOf("Ada"), 7.3)).toEqual(first);
    expect(at(seedOf("Bo"), 7.3)).not.toEqual(first);
  });

  // Why: another choice of walk is one changed line only if that line does it.
  it("goes away with `uneven`, and the weight stays where it is set", () => {
    const even = (weight: number) => ({ weight, uneven: 0 });
    expect(gaitAt(5, 3.2, even(0))).toEqual(PLAIN);
    expect(gaitAt(5, 9.9, even(1))).toEqual(HEAVY);
    const [a, b] = [2.2, 6.2].map((n) => footfallAt(5, n, 0, even(1)));
    for (const key of ["ahead", "spot", "wide", "up", "tip"] as const) {
      expect(a![key]).toBeCloseTo(b![key], 9);
    }
  });
});

// Why: chance that changes under a foot that stands makes it slide.
it("decides where a foot comes down before it is there", () => {
  fc.assert(
    fc.property(seeds, fc.integer({ min: 0, max: 500 }), (seed, turn) => {
      const at = (p: number) => footfallAt(seed, turn + p, 0);
      const landed = at(0);
      for (const p of [0.1, 0.3, STANCE - 0.001]) {
        const { spot, wide, together, isOnGround } = at(p);
        expect(isOnGround).toBe(true);
        expect({ spot, wide, together }).toEqual({
          ...{ spot: landed.spot, wide: landed.wide },
          together: landed.together,
        });
      }
      // It gets there without a jump.
      const before = footfallAt(seed, turn - 1e-7, 0);
      expect(before.isOnGround).toBe(false);
      expect(before.ahead + before.spot).toBeCloseTo(1 + landed.spot, 4);
      expect(before.up).toBeCloseTo(0, 4);
    }),
  );
});
