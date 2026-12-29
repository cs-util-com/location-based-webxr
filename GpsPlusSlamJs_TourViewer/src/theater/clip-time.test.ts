/**
 * Why these tests matter: every figure, voice and pin of a play is found
 * through this one pair of functions. A mistake of a tenth of a second here
 * shifts a whole play against itself.
 */
import { assert, constant, double, integer, property, tuple } from "fast-check";
import { array, option, record } from "fast-check";
import { describe, expect, it } from "vitest";
import {
  clipSecond,
  endSecond,
  leftSecond,
  pausesIn,
  sceneSecond,
  stretchesOf,
  takeSecond,
  type ClipTime,
  type Pause,
} from "./clip-time";

const seconds = (min: number, max: number) =>
  double({ min, max, noNaN: true, noDefaultInfinity: true });

/** Rests one behind the other, some that touch. */
const restsFrom = (gaps: readonly (readonly number[])[]): Pause[] => {
  let t = 0;
  return gaps.map(([gapS, recordedS, lengthS]) => {
    const fromS = t + gapS!;
    t = fromS + recordedS!;
    return { fromS, toS: t, lengthS: lengthS! };
  });
};
const pauses = array(
  tuple(option(seconds(0, 20), { nil: 0 }), seconds(0.1, 10), seconds(0.1, 30)),
  { maxLength: 5 },
).map(restsFrom);
const clips = record({
  startS: seconds(0, 3600),
  fromS: seconds(0, 40),
  pauses,
});
/** Sums of an hour are rounded by less, seconds. */
const EXACT_S = 1e-9;

describe("a clip without pulled rests", () => {
  // Why this test matters: this is every play that was recorded so far.
  it("is the sum that every place had before, to the last bit", () => {
    assert(
      property(seconds(0, 3600), seconds(-3600, 7200), (startS, t) => {
        for (const clip of [{ startS }, { startS, fromS: 0, pauses: [] }]) {
          // Second 0 is the same second with a minus before it: `+ 0`.
          expect(takeSecond(clip, t) + 0).toBe(t - startS + 0);
          expect(sceneSecond(clip, t)).toBe(startS + t);
          expect(clipSecond(clip, t)).toBe(t);
        }
      }),
      { examples: [[0, -0]] },
    );
  });

  it("may begin within its recording", () => {
    const clip = { startS: 10, fromS: 3 };
    expect(takeSecond(clip, 12)).toBe(5);
    expect(sceneSecond(clip, 5)).toBe(12);
    expect(takeSecond(clip, 9)).toBe(2);
  });
});

describe("a clip with pulled rests", () => {
  it("runs slower in a longer one and faster in a shorter one", () => {
    const clip: ClipTime = {
      startS: 100,
      pauses: [
        { fromS: 2, toS: 4, lengthS: 6 },
        { fromS: 5, toS: 7, lengthS: 0.5 },
      ],
    };
    expect(
      [99, 102, 105, 108, 109, 109.25, 109.5, 111].map((s) =>
        takeSecond(clip, s),
      ),
    ).toEqual([-1, 2, 3, 4, 5, 6, 7, 8.5]);
  });

  // Why this test matters: a clip that begins behind a rest, or in the middle
  // of one, begins all the same where it says.
  it.each([4, 6.5, 8])("begins at its own second from %s on", (fromS) => {
    const rest = { fromS: 5, toS: 7, lengthS: 9 };
    const clip = { startS: 20, fromS, pauses: [rest] };
    expect(takeSecond(clip, 20)).toBeCloseTo(fromS, 9);
    expect(sceneSecond(clip, fromS)).toBe(20);
  });

  it("comes back to the same second, both ways", () => {
    assert(
      property(clips, seconds(-100, 200), (clip, t) => {
        const there = sceneSecond(clip, t);
        expect(Math.abs(takeSecond(clip, there) - t)).toBeLessThan(EXACT_S);
        const s = clip.startS + t;
        const back = sceneSecond(clip, takeSecond(clip, s));
        // A rest of ten seconds that lasts a tenth has hundred times as much
        // of the rounding.
        expect(Math.abs(back - s)).toBeLessThan(300 * EXACT_S);
      }),
    );
  });

  it("never runs backwards", () => {
    assert(
      property(
        clips,
        array(seconds(-100, 200), { minLength: 2, maxLength: 30 }),
        (clip, ts) => {
          const inTurn = [...ts].sort((a, b) => a - b);
          for (const of of [takeSecond, sceneSecond]) {
            const from = of === takeSecond ? clip.startS : 0;
            const all = inTurn.map((t) => of(clip, from + t));
            for (let i = 1; i < all.length; i++) {
              expect(all[i]! - all[i - 1]!).toBeGreaterThan(-EXACT_S);
            }
          }
        },
      ),
    );
  });

  // Why this test matters: a finger pulls a rest step by step. Where the
  // figure is may never jump on the way, also not as the rest grows past
  // twice its length.
  it("changes a little when a rest changes a little", () => {
    assert(
      property(
        clips,
        integer({ min: 0, max: 4 }),
        seconds(0, 100),
        constant(1e-4),
        (clip, n, s, stepS) => {
          const changed = clip.pauses.map((pause, i) =>
            i === n ? { ...pause, lengthS: pause.lengthS + stepS } : pause,
          );
          const at = (of: readonly Pause[]) =>
            takeSecond({ ...clip, pauses: of }, clip.startS + s);
          // The steepest rest runs a hundred times as fast as it was recorded.
          expect(Math.abs(at(changed) - at(clip.pauses))).toBeLessThan(
            200 * stepS,
          );
        },
      ),
    );
  });
});

describe("what is heard of a clip", () => {
  it("is all of it without a pulled rest", () => {
    expect(stretchesOf({}, 4.25)).toEqual([{ atS: 0, untilS: 4.25, takeS: 0 }]);
    expect(stretchesOf({ fromS: 2 }, 3)).toEqual([
      { atS: 0, untilS: 3, takeS: 2 },
    ]);
  });

  it("leaves out the rests that last another time", () => {
    const pauses = [
      { fromS: 2, toS: 4, lengthS: 6 },
      { fromS: 5, toS: 7, lengthS: 0.5 },
    ];
    expect(stretchesOf({ pauses }, 12)).toEqual([
      { atS: 0, untilS: 2, takeS: 0 },
      { atS: 8, untilS: 9, takeS: 4 },
      { atS: 9.5, untilS: 12, takeS: 7 },
    ]);
    // It is cut within the second rest, or begins behind the first one.
    expect(stretchesOf({ pauses }, 9.2)).toHaveLength(2);
    expect(stretchesOf({ pauses, fromS: 3 }, 6)).toEqual([
      { atS: 3, untilS: 4, takeS: 4 },
      { atS: 4.5, untilS: 6, takeS: 7 },
    ]);
  });

  // Why this test matters: a word that is left out, or comes twice, is worse
  // than any wrong rest.
  it("is every word of it once, at its own second", () => {
    assert(
      property(clips, seconds(0.3, 100), (clip, lengthS) => {
        let before = 0;
        for (const { atS, untilS, takeS } of stretchesOf(clip, lengthS)) {
          expect(atS).toBeGreaterThanOrEqual(before - EXACT_S);
          expect(untilS).toBeGreaterThan(atS);
          expect(untilS).toBeLessThanOrEqual(lengthS);
          const mid = (atS + untilS) / 2;
          const at = takeSecond(clip, clip.startS + mid);
          expect(Math.abs(at - (takeS + mid - atS))).toBeLessThan(
            300 * EXACT_S,
          );
          before = untilS;
        }
      }),
    );
  });
});

it("knows the recorded second of a clip's end, and where it was left", () => {
  const pauses = [{ fromS: 2, toS: 4, lengthS: 6 }];
  const older = { startS: 10, lengthS: 9, pauses };
  expect(endSecond(older)).toBe(5);
  expect(endSecond({ lengthS: 9 })).toBe(9);
  // Why this matters: the two starts alone say 9, and a rest that is pulled
  // later would move the place where the next take begins.
  expect(leftSecond(older, { startS: 19 })).toBe(5);
  expect(leftSecond(older, { startS: 19, leftAtS: 4.5 })).toBe(4.5);
});

describe("the rests in a file", () => {
  const rest = { fromS: 2, toS: 4, lengthS: 6 };
  it("are taken as they are", () => {
    const all = [rest, { fromS: 4, toS: 5, lengthS: 0.1 }];
    expect(pausesIn(JSON.parse(JSON.stringify(all)))).toEqual(all);
    expect(pausesIn([])).toEqual([]);
  });

  // Why this test matters: a play in which one rest is left out silently is
  // shifted from there to its end.
  it.each([
    ["no list", {}],
    ["no rest in it", [null]],
    ["a second as text", [{ ...rest, fromS: "2" }]],
    ["no length", [{ ...rest, lengthS: 0 }]],
    ["a length below 0", [{ ...rest, lengthS: -1 }]],
    ["a rest without time", [{ ...rest, toS: 2 }]],
    ["a rest before the recording", [{ ...rest, fromS: -1 }]],
    ["one over another", [rest, { fromS: 3, toS: 5, lengthS: 1 }]],
    ["the wrong order", [{ fromS: 4, toS: 5, lengthS: 1 }, rest]],
  ])("are refused as a whole with %s", (_name, value) => {
    expect(pausesIn(value)).toBeNull();
  });
});
