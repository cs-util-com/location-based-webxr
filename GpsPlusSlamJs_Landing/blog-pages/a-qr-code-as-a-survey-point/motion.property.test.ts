import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { clearness, guesses } from "./blocks";
import { ease, glide } from "./motion";
import { firstLook } from "./place";

const num = (min: number, max: number): fc.Arbitrary<number> =>
  fc.double({ min, max, noNaN: true });

describe("glide, for any distance and pace", () => {
  // Why this test matters: the drawing stops when nothing moves. A movement that
  // overshoots or never arrives would keep it running for ever.
  it("comes closer with every step, never passes, and arrives", () => {
    fc.assert(
      fc.property(num(-9, 9), num(-9, 9), num(3, 40), (from, to, speed) => {
        let at = from;
        let steady = true;
        for (let i = 0; i < 400 && at !== to; i++) {
          const next = glide(at, to, 1 / 30, speed);
          steady &&=
            Math.abs(to - next) < Math.abs(to - at) &&
            (to - next) * (to - from) >= 0;
          at = next;
        }
        expect(steady).toBe(true);
        expect(Math.abs(to - at)).toBe(0);
      }),
      // 0 and -0 are one place: nothing moves, so the start stays as it is.
      { examples: [[0, -0, 3]] },
    );
  });
});

describe("ease", () => {
  // Why this test matters: the code only counts as hung up at exactly 1.
  it("goes from exactly 0 to exactly 1 without turning back", () => {
    expect([ease(0), ease(1)]).toEqual([0, 1]);
    fc.assert(
      fc.property(num(0, 1), num(0, 1), (a, b) => {
        expect((ease(b) - ease(a)) * (b - a)).toBeGreaterThanOrEqual(0);
      }),
    );
  });
});

describe("the possible places, for any moment", () => {
  // Why this test matters: this is the point of the page. With the code at its
  // place one block is left, exactly on its base; without it all are faint.
  it("are one when the phone knows its place", () => {
    fc.assert(
      fc.property(num(0, 1e5), fc.boolean(), (time, still) => {
        const known = guesses({ ...firstLook(), doubt: 0 }, time, still);
        expect(known.flat().every((v) => v === 0)).toBe(true);
      }),
    );
    expect([0, 1, 2].map((i) => clearness(i, 0))).toEqual([1, 0, 0]);
    expect(clearness(0, 1)).toBeCloseTo(clearness(3, 1));
  });
});
