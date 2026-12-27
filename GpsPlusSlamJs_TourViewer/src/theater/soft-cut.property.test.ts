/**
 * Why these properties matter: whoever acts a figure in one go must get back
 * what they did, to the last bit, and no cut may ever fall into a word or
 * break the picture, whatever was recorded.
 */
import fc from "fast-check";
import { Quaternion } from "three";
import { describe, expect, it } from "vitest";
import {
  acted,
  BEHIND_S,
  KING,
  putBeside,
  spliced,
  SQUIRREL,
} from "../test-support/cut-measure";
import { chooseCut, softCuts } from "./soft-cut";
import { HEAD_MOTIONS } from "./synthetic-head-motion";

const motion = fc.constantFrom(...HEAD_MOTIONS);
const size = fc.constantFrom(KING, SQUIRREL);
const second = fc.double({ min: 0.5, max: 8, noNaN: true });

describe("softCuts", () => {
  it("changes nothing at all without a cut", () => {
    fc.assert(
      fc.property(motion, size, second, second, (of, by, t, at) => {
        const moving = acted(of, by);
        expect(softCuts(moving, [], by.headM)).toBe(moving);
        // One that leaves nothing out is none.
        const none = [{ fromS: at, toS: at }];
        expect(softCuts(moving, none, by.headM)(t)).toStrictEqual(moving(t));
      }),
    );
  });

  it("changes nothing before the first cut", () => {
    fc.assert(
      fc.property(motion, motion, second, second, (x, y, a, back) => {
        const before = acted(x, KING);
        const all = spliced(before, acted(y, KING));
        const cut = { fromS: a, toS: BEHIND_S + 1 };
        const t = a - back;
        expect(softCuts(all, [cut], KING.headM)(t)).toStrictEqual(all(t));
      }),
    );
  });

  it("goes on exactly from where it was, and ends as it was acted", () => {
    fc.assert(
      fc.property(
        ...([motion, motion, size, second, second] as const),
        fc.double({ min: 0, max: 1, noNaN: true }),
        fc.double({ min: -180, max: 180, noNaN: true }),
        (x, y, by, a, b, awayM, turnDeg) => {
          const before = acted(x, by);
          const after = putBeside(acted(y, by), b, before(a), awayM, turnDeg);
          const cut = { fromS: a, toS: BEHIND_S + b };
          const all = spliced(before, after);
          const seen = softCuts(all, [cut], by.headM);
          const [last, first] = [before(a), seen(cut.toS)!];
          for (const i of [0, 1, 2] as const) {
            expect(first.feet[i]).toBeCloseTo(last.feet[i], 6);
            expect(first.head.position[i]).toBeCloseTo(
              last.head.position[i],
              6,
            );
          }
          const turn = new Quaternion(...first.head.rotation).angleTo(
            new Quaternion(...last.head.rotation),
          );
          expect(turn).toBeLessThan(1e-6);
          const over = cut.toS + 1.21;
          expect(seen(over)!.head).toStrictEqual(all(over).head);
        },
      ),
    );
  });
});

describe("softCuts with places that fade out whole", () => {
  // Why this matters: a figure that stays beside its marks, by however little,
  // is beside them at each cut anew.
  it("ends to the last bit where it was acted, or at the second it must", () => {
    fc.assert(
      fc.property(
        ...([motion, motion, size, second, second] as const),
        fc.double({ min: 0, max: 5, noNaN: true }),
        fc.double({ min: 0.01, max: 4, noNaN: true }),
        fc.option(fc.double({ min: 0.01, max: 2, noNaN: true })),
        (x, y, by, a, b, awayM, quietS, mostS) => {
          const after = putBeside(acted(y, by), b, acted(x, by)(a), awayM, 100);
          const all = spliced(acted(x, by), after);
          const toS = BEHIND_S + b;
          const untilS = mostS === null ? undefined : toS + mostS;
          const seen = softCuts(
            all,
            [{ fromS: a, toS, quietS, untilS }],
            by.headM,
          );
          const over = untilS ?? toS + Math.max(1.2, 1.5 * quietS) + 1e-9;
          expect(seen(over)).toStrictEqual(all(over));
          expect(seen(over + 1)).toStrictEqual(all(over + 1));
        },
      ),
    );
  });
});

describe("chooseCut", () => {
  it("never leaves the silences it was given", () => {
    const silence = fc.record({
      fromS: second,
      lengthS: fc.double({ min: 0, max: 1.5, noNaN: true }),
    });
    fc.assert(
      fc.property(
        ...([motion, silence, silence] as const),
        fc.double({ min: 0.2, max: 1.5, noNaN: true }),
        (of, one, two, pauseS) => {
          const before = { fromS: one.fromS, toS: one.fromS + one.lengthS };
          const fromS = 20 + two.fromS;
          const after = { fromS, toS: fromS + two.lengthS };
          const cut = chooseCut(acted(of, KING), before, after, KING.headM, {
            pauseS,
          })!;
          expect(cut.fromS).toBeGreaterThanOrEqual(before.fromS);
          expect(cut.fromS).toBeLessThanOrEqual(before.toS);
          expect(cut.toS).toBeGreaterThanOrEqual(after.fromS);
          expect(cut.toS).toBeLessThanOrEqual(after.toS);
        },
      ),
    );
  });
});
