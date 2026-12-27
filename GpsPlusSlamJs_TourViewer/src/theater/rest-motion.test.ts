/**
 * Why these tests matter: an actor who shifts the weight in a short rest must
 * not wade through a long one in slow motion, and nobody may see where moving
 * ends and standing begins.
 */
import fc from "fast-check";
import { Quaternion } from "three";
import { describe, expect, it } from "vitest";
import {
  acted,
  goesOver,
  KING,
  measure,
  putBeside,
  type Moving,
} from "../test-support/cut-measure";
import { clipSecond, takeSecondAfter, type Pause } from "./clip-time";
import type { PlacedFigure } from "./figure-place";
import { inRests, restAt, stretched } from "./rest-motion";
import { HEAD_MOTIONS } from "./synthetic-head-motion";

const n = (min: number, max: number) => fc.double({ min, max, noNaN: true });

describe("a rest that lasts another time", () => {
  it("is stretched evenly up to twice its length", () => {
    expect(stretched(1, 2, 1)).toEqual({ takeS: 0.5, still: 0 });
    expect(stretched(0.25, 0.5, 1)).toEqual({ takeS: 0.5, still: 0 });
  });

  it("lets the figure stand in the middle of a longer one", () => {
    expect(stretched(5, 10, 1)).toEqual({ takeS: 0.5, still: 1 });
    expect(stretched(2, 10, 1).still).toBe(1);
    expect(stretched(0.2, 10, 1)).toEqual({ takeS: 0.1, still: 0 });
  });

  it("is found by the second of the recording", () => {
    const pauses = [
      { fromS: 1, toS: 2, lengthS: 1.5 },
      { fromS: 3, toS: 4, lengthS: 12 },
    ];
    expect(restAt(undefined, 1)).toBeNull();
    expect(restAt(pauses, 1)).toBeNull();
    expect(restAt(pauses, 2.5)).toBeNull();
    expect(restAt(pauses, 1.3)).toEqual({ takeS: 1.3, still: 0 });
    expect(restAt(pauses, 3.5)).toEqual({ takeS: 3.5, still: 1 });
    expect(restAt(pauses, 3.01)!.takeS).toBeCloseTo(3.06, 9);
  });

  // Why this test matters: a pin says where the figure is at a second of its
  // recording. It has to be seen exactly then.
  it("shows exactly the second of each mark, and stands between them", () => {
    const pauses = [{ fromS: 3, toS: 4, lengthS: 12 }];
    const marks = [3.8, 1, 3.2];
    for (const t of [3.2, 3.8]) {
      const { takeS, still } = restAt(pauses, t, marks)!;
      expect(takeS).toBeCloseTo(t, 9);
      expect(still).toBe(0);
    }
    expect(restAt(pauses, 3.5, marks)!.still).toBe(1);
    expect(restAt(pauses, 3.45, marks)!.takeS).toBeCloseTo(3.5, 9);
  });

  // The prototype page is the measure.
  it("says the same as the prototype", async () => {
    const url = new URL(
      "../../public/prototypes/theater-pauses/pauses.js",
      import.meta.url,
    );
    const was = (await import(/* @vite-ignore */ url.href)) as {
      stretched: (
        s: number,
        now: number,
        was: number,
      ) => { rec: number; still: number };
    };
    fc.assert(
      fc.property(n(0, 1), n(0.01, 30), n(0.01, 9), (part, nowS, wasS) => {
        const s = part * nowS;
        const here = stretched(s, nowS, wasS);
        const { rec, still } = was.stretched(s, nowS, wasS);
        expect(here.takeS).toBeCloseTo(rec, 9);
        expect(here.still).toBeCloseTo(still, 9);
      }),
    );
  });

  it("never goes back, never jumps, and begins and ends as recorded", () => {
    fc.assert(
      fc.property(n(0.05, 30), n(0.05, 9), (nowS, wasS) => {
        expect(stretched(0, nowS, wasS).takeS).toBeCloseTo(0, 9);
        expect(stretched(nowS, nowS, wasS).takeS).toBeCloseTo(wasS, 9);
        const fastest = Math.max(0.5, wasS / nowS);
        const settleS = Math.min(nowS - 2 * wasS, 2 * wasS, 1);
        let last = stretched(0, nowS, wasS);
        for (let i = 1; i <= 200; i++) {
          const stepS = nowS / 200;
          const now = stretched(i * stepS, nowS, wasS);
          expect(now.takeS - last.takeS).toBeGreaterThanOrEqual(-1e-9);
          expect(now.takeS - last.takeS).toBeLessThan(stepS * fastest + 1e-9);
          const most =
            settleS > 0 ? (Math.PI / 2) * (stepS / settleS) + 1e-9 : 1e-9;
          expect(Math.abs(now.still - last.still)).toBeLessThan(most);
          last = now;
        }
      }),
    );
  });
});

const FROM_S = 1.4;
/** An actor who in a rest of `restS` goes `awayM` away and turns, for each two
 *  of the motions. */
const acts = (restS: number, awayM: number, turnDeg: number): Moving[] =>
  HEAD_MOTIONS.flatMap((x) =>
    HEAD_MOTIONS.map((y) => {
      const before = acted(x, KING);
      const after = putBeside(
        acted(y, KING),
        restS,
        before(FROM_S),
        awayM,
        turnDeg,
      );
      return goesOver(before, after, FROM_S, restS);
    }),
  );
/** What is seen `s` seconds of the scene after such a rest began. */
function seenIn(all: Moving, restS: number, lengthS: number): Moving {
  const pauses = [{ fromS: FROM_S, toS: FROM_S + restS, lengthS }];
  const seen = inRests(all, { pauses });
  return (s) => seen(takeSecondAfter({ pauses }, FROM_S + s)).placed!;
}
const turnOf = (a: PlacedFigure, b: PlacedFigure): number => {
  const [p, q] = [a, b].map(({ head }) => new Quaternion(...head.rotation));
  return (p!.angleTo(q!) * 180) / Math.PI;
};
const farOf = (a: PlacedFigure, b: PlacedFigure): number =>
  Math.hypot(
    ...a.feet.map((v, i) => v - b.feet[i]!),
    a.head.position[1] - b.head.position[1],
  );

describe("a rest that is shorter than it was recorded", () => {
  it("shows its end at the speed at which that was acted", () => {
    const pauses = [{ fromS: 2, toS: 10, lengthS: 0.5 }];
    // 0.2 s before the rest is over: a fortieth of what was recorded each.
    const t = takeSecondAfter({ pauses }, 2.3);
    expect(restAt(pauses, t)!.takeS).toBeCloseTo(9.8, 9);
    expect(restAt(pauses, t)!.still).toBe(0);
    // From one mark to the next the same.
    const marks = [6];
    const [early, late] = [2.1, 2.4].map(
      (s) => restAt(pauses, takeSecondAfter({ pauses }, s), marks)!.takeS,
    );
    expect(early).toBeCloseTo(6 - 0.15, 9);
    expect(late).toBeCloseTo(10 - 0.1, 9);
    expect(restAt(pauses, 6, marks)!.takeS).toBe(6);
  });

  // Six degrees from picture to picture is the fastest nod. Hurried through,
  // the same rests turn the head by up to 30.
  it.each([
    [8, 0.4, 0, 0],
    [8, 0.4, 1, 90],
    [8, 2, 3, 180],
    [3, 0.3, 0.5, 45],
    [3, 1.5, 1, 90],
    [3, 2.7, 1, 90],
  ])(
    "is no twitch: %d s in %d s, %d m and %d degrees on",
    (restS, lengthS, awayM, turnDeg) => {
      for (const all of acts(restS, awayM, turnDeg)) {
        const seen = seenIn(all, restS, lengthS);
        const is = measure(seen, seen, -0.2, lengthS + 1.4);
        expect(is.stepDeg).toBeLessThan(10);
        // The way is no faster than it was when all of it was hurried through,
        // or else than somebody who walks while walking.
        const hurried: Moving = (s) =>
          all(
            s < 0
              ? FROM_S + s
              : FROM_S +
                  (s < lengthS ? (s * restS) / lengthS : s + restS - lengthS),
          );
        const was = measure(hurried, hurried, -0.2, lengthS + 1.4);
        expect(is.speed).toBeLessThan(Math.max(1.05 * was.speed, 3));
      }
    },
  );

  // Why this test matters: somebody pulls the rest and looks at one moment.
  // There is no length at which the picture jumps.
  it("changes evenly while it is pulled, also as it begins to be shorter", () => {
    const restS = 3;
    let [mostM, mostDeg] = [0, 0];
    for (const all of acts(restS, 1, 90))
      for (const lengthS of [0.3, 0.9, 1.5, 2.1, 2.7, 2.995, 3, 3.005]) {
        const [a, b] = [-0.005, 0.005].map((by) =>
          seenIn(all, restS, lengthS + by),
        );
        for (let s = 0.02; s < lengthS - 0.01; s += 0.1) {
          mostM = Math.max(mostM, farOf(a!(s), b!(s)));
          mostDeg = Math.max(mostDeg, turnOf(a!(s), b!(s)));
        }
      }
    expect(mostM).toBeLessThan(0.05);
    expect(mostDeg).toBeLessThan(5);
  });

  const second = n(0, 20);
  const motion = fc.constantFrom(...acts(8, 2, 120));
  /** Rests that follow each other at any distance, and may touch. */
  const rests = fc
    .array(fc.record({ gapS: n(0, 2), restS: n(0.05, 6), part: n(0.02, 3) }), {
      minLength: 1,
      maxLength: 5,
    })
    .map((all) => {
      let endS = 0.5;
      return all.map(({ gapS, restS, part }): Pause => {
        const fromS = endS + gapS;
        endS = fromS + restS;
        return { fromS, toS: endS, lengthS: part * restS };
      });
    });

  it("keeps all marks to the bit, and what is far behind it", () => {
    fc.assert(
      fc.property(
        motion,
        rests,
        fc.array(second, { maxLength: 4 }),
        (all, pauses, marks) => {
          const seen = inRests(all, { pauses }, marks);
          const isLong = (t: number) => {
            const rest = pauses.find(({ fromS, toS }) => t > fromS && t < toS);
            return rest && rest.lengthS >= rest.toS - rest.fromS;
          };
          // In a long one it is there but for how numbers are rounded.
          for (const mark of marks)
            expect(farOf(seen(mark).placed!, all(mark))).toBeLessThan(1e-6);
          for (const mark of marks.filter((one) => !isLong(one)))
            expect(seen(mark).placed).toStrictEqual(all(mark));
          const [first, last] = [pauses[0]!, pauses.at(-1)!];
          expect(seen(first.fromS).placed).toStrictEqual(all(first.fromS));
          // The longest that anything goes on behind a rest.
          const calmS = Math.max(1.2, last.lengthS / 2) + 1e-6;
          const t = last.toS + Math.max(calmS, 9);
          expect(seen(t).placed).toStrictEqual(all(t));
        },
      ),
    );
  });

  it("never jumps, whatever rests follow each other and are marked", () => {
    fc.assert(
      fc.property(
        motion,
        rests,
        fc.array(second, { maxLength: 4 }),
        (all, pauses, marks) => {
          const seen = inRests(all, { pauses }, marks);
          const cuts = pauses.flatMap(({ fromS, toS }) => [fromS, toS]);
          for (const t of [...cuts, ...marks]) {
            const [a, b] = [t - 1e-7, t + 1e-7].map((at) => seen(at).placed!);
            expect(farOf(a!, b!)).toBeLessThan(1e-3);
            expect(turnOf(a!, b!)).toBeLessThan(0.1);
          }
        },
      ),
    );
  });

  // Why this test matters: a pause that somebody pulls longer soon behind a
  // shortened one must not hold the figure half turned for seconds.
  it("is over in the time of the scene, whatever rests come behind it", () => {
    let longer = 0;
    fc.assert(
      fc.property(motion, rests, n(0, 12), (all, pauses, more) => {
        const begins = pauses.filter(
          (one) => one.lengthS < one.toS - one.fromS,
        );
        const last = begins.at(-1);
        if (last === undefined) return;
        const at = clipSecond({ pauses }, last.fromS);
        const s = at + Math.max(1.2, 1.5 * last.lengthS) + 1e-6 + more;
        const t = takeSecondAfter({ pauses }, s);
        const rest = restAt(pauses, t);
        longer += rest ? 1 : 0;
        expect(inRests(all, { pauses })(t).placed).toStrictEqual(
          all(rest?.takeS ?? t),
        );
      }),
      { numRuns: 500 },
    );
    expect(longer).toBeGreaterThan(20);
  });

  it("goes on fading in a longer rest as evenly as without it", () => {
    const [short, long] = [
      { fromS: 2, toS: 10, lengthS: 0.1 },
      { fromS: 10.2, toS: 10.8, lengthS: 8 },
    ];
    const turning: Moving = (t) => {
      const half =
        ((170 * Math.PI) / 360) * Math.min(1, Math.max(0, (t - 4) / 4));
      const rotation = [0, Math.sin(half), 0, Math.cos(half)] as const;
      return { feet: [0, 0, 0], head: { position: [0, 1.4, 0], rotation } };
    };
    const [one, both] = [[short], [short, long]].map((pauses) => {
      const seen = inRests(turning, { pauses });
      return (s: number) => seen(takeSecondAfter({ pauses }, s)).placed!;
    });
    for (let s = 2; s < 7; s += 0.05)
      expect(turnOf(one!(s), both!(s))).toBeLessThan(1e-4);
    expect(both!(3.3)).toStrictEqual(turning(10.3));
  });

  // Whoever acts in one go, or only makes rests longer, gets what they had.
  it("changes nothing where no rest is shorter", () => {
    fc.assert(
      fc.property(motion, rests, second, (all, some, t) => {
        const pauses = some.map((one) => ({
          ...one,
          lengthS: Math.max(one.lengthS, one.toS - one.fromS),
        }));
        const rest = restAt(pauses, t);
        expect(inRests(all, { pauses })(t)).toStrictEqual({
          placed: all(rest?.takeS ?? t),
          still: rest?.still ?? 0,
        });
        expect(inRests(all, {})(t).placed).toStrictEqual(all(t));
      }),
    );
  });
});
