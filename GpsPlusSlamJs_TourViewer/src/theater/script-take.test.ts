/**
 * Why these tests matter: the tape holds every try and every wait, and the
 * numbers made here are all that tells the play what of it counts. A rest that
 * is off by a little cuts a word, plays a slip of the tongue, or lets two
 * figures talk past each other for the rest of the scene.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  pausesIn,
  sceneSecond,
  stretchesOf,
  takeSecondAfter,
} from "./clip-time";
import type { PlacedFigure } from "./figure-place";
import { inRests } from "./rest-motion";
import { heardOf, spokenOf } from "./script-take";
import {
  BREATH_S,
  createRun,
  lengthOf,
  ownKept,
  reduce,
  roleOf,
  type ScriptAction,
  type ScriptRun,
} from "./script-turns";
import { NATURAL_S } from "./speech-moves";

/** "o" is said by the person, "v" has a recording of 2 s, "s" has none and
 *  passes in 1 s. The id of a line is its number. */
function runOf(play: string, now = 0): ScriptRun {
  const lines = [...play].map((actorId, i) => ({
    ...{ id: `${i}`, actorId, text: "Hm." },
  }));
  const voiced = lines.filter(({ actorId }) => actorId === "v");
  const run = createRun({
    ...{ parts: [{ lines }], actorId: "o" },
    voiceS: Object.fromEntries(voiced.map(({ id }) => [id, 2])),
  });
  return reduce(run, { type: "start", now });
}
/** The run after all of these, each `[type, now]`, or with a voice behind. */
const after = (
  run: ScriptRun,
  ...actions: readonly (readonly [
    type: "tick" | "said" | "cut" | "again" | "pause" | "resume" | number,
    now: number,
    fromS?: number,
    toS?: number,
  ])[]
): ScriptRun =>
  actions.reduce((before, [type, now, fromS, toS]) => {
    const voice =
      fromS === undefined || toS === undefined ? null : { fromS, toS };
    const action: ScriptAction =
      typeof type === "number"
        ? { type: "back", index: type, now, voice }
        : { type, now, voice, hasSpoken: false };
    // The page ticks with every picture.
    return reduce(reduce(before, { type: "tick", now }), action);
  }, run);
const again = (now: number, hasSpoken: boolean): ScriptAction => ({
  ...{ type: "again", now, hasSpoken },
});

const idsOf = (lines: readonly { readonly lineId: string }[]) =>
  lines.map(({ lineId }) => lineId).join("");

describe("what a take stores", () => {
  it("is each own line with its words and its seconds of the tape", () => {
    const run = after(
      runOf("ovo"),
      ["said", 2.05, 0.2, 2],
      ["said", 6, 4.5, 5],
    );
    expect(spokenOf(run).lines).toEqual([
      { lineId: "0", fromS: 0.2, toS: 2, words: "Hm.", by: "tap" },
      { lineId: "2", fromS: 4.5, toS: 5, words: "Hm.", by: "tap" },
    ]);
  });

  it("has no rests when nobody waited and nothing was repeated", () => {
    const run = after(
      runOf("ovsoo"),
      ["said", 2.05, 0.2, 2],
      // 2.4 to 4.4 and 4.75 to 5.75.
      ["said", 7, 6, 6.98],
      ["said", 8, 7.1, 8],
    );
    expect(run.phase).toBe("done");
    expect(spokenOf(run)).toMatchObject({ rests: [], lengthS: 8, newer: [] });
    expect(heardOf(run)).toEqual([
      { lineId: "1", actorId: "v", atS: expect.closeTo(2.4, 9), lengthS: 2 },
    ]);
  });

  it("makes each wait as short as an answer, and no voice", () => {
    const run = after(runOf("ovo"), ["said", 7, 3, 5], ["said", 20, 12, 13]);
    const { fromS, rests, lengthS } = spokenOf(run);
    expect(fromS).toBeCloseTo(3 - NATURAL_S, 9);
    // The first word; from the last word over the tap to the voice; the voice.
    expect(rests).toEqual([
      { fromS, toS: 3, lengthS: 3 - fromS },
      { fromS: 5, toS: 7 + BREATH_S, lengthS: expect.closeTo(NATURAL_S, 9) },
      { fromS: 9.35, toS: 12, lengthS: expect.closeTo(NATURAL_S, 9) },
    ]);
    expect(lengthS).toBeCloseTo(3 * NATURAL_S + 5, 9);
    expect(heardOf(run)[0]!.atS).toBeCloseTo(2 * NATURAL_S + 2, 9);
  });

  it("leaves out a try that was said again", () => {
    const run = after(
      runOf("ov"),
      ["said", 2.05, 0.2, 2],
      ["again", 3],
      ["said", 5.05, 3.2, 5],
      ["tick", 9],
    );
    const { lines, fromS, rests, lengthS } = spokenOf(run);
    expect(lines).toMatchObject([{ fromS: 3.2, toS: 5 }]);
    expect(fromS).toBeCloseTo(3, 9);
    expect(rests).toEqual([{ fromS, toS: 3.2, lengthS: 3.2 - fromS }]);
    expect(lengthS).toBeCloseTo(2, 9);
    expect(heardOf(run)[0]!.atS).toBeCloseTo(2.4, 9);
  });

  // Why this test matters: a rest of no length cannot be played. The least
  // one must not make another one of every rest behind it.
  it("leaves out all that was before the first voice", () => {
    const run = after(runOf("vo", 5), ["said", 9, 7.2, 8.9]);
    const { fromS, rests, lengthS } = spokenOf(run);
    expect(fromS).toBe(4.999);
    expect(rests).toEqual([{ fromS, toS: 5, lengthS: 5 - fromS }]);
    expect(lengthS).toBeCloseTo(3.901, 9);
    expect(heardOf(run)[0]!.atS).toBe(0.001);
  });

  // Why this test matters: whoever walked to the place before the first word
  // must not be seen gliding there while it is spoken.
  it("begins where the actor stood then, not where the tape began", () => {
    const walked = (t: number): PlacedFigure => ({
      feet: [Math.min(t, 5), 0, 0],
      head: { position: [0, 1.4, 0], rotation: [0, 0, 0, 1] },
    });
    for (const first of [
      after(runOf("vo", 5), ["said", 9, 7.2, 8.9]),
      after(runOf("oo"), ["said", 9, 6, 8.9]),
    ]) {
      const { fromS, rests: pauses, lengthS } = spokenOf(first);
      const seen = inRests(walked, { fromS, pauses });
      for (let s = 0; s < lengthS; s += 0.05) {
        const t = takeSecondAfter({ fromS, pauses }, s);
        expect(seen(t).placed!.feet[0]).toBeCloseTo(5, 2);
      }
    }
  });

  it("has a cut-in where it was, however long the others waited", () => {
    const run = after(
      runOf("ovov"),
      ["said", 9, 1, 2],
      // The voice begins at 9.35.
      ["cut", 10.35],
      ["said", 10.9, 10.45, 10.8],
      ["tick", 30],
    );
    const { fromS, rests, lines } = spokenOf(run);
    const [first, second] = heardOf(run);
    const at = sceneSecond(
      { startS: 0, fromS, pauses: rests },
      lines[1]!.fromS,
    );
    expect(at - first!.atS).toBeCloseTo(1.1, 9);
    expect(second!.atS).toBeCloseTo(first!.atS + 2 + BREATH_S, 9);
  });

  // Why this test matters: who goes back and then stops has on the tape a new
  // first line behind an old last one. One clip cannot turn that round.
  it("takes an older try where the newest are not in order", () => {
    const run = after(
      runOf("ovov"),
      ["said", 2.05, 0.2, 2],
      ["said", 6, 4.5, 5.9],
      [0, 7],
      ["said", 9, 7.2, 8.9],
      ["pause", 10],
    );
    const { lines, newer } = spokenOf(run);
    expect(lines.map((one) => one.fromS)).toEqual([0.2, 4.5]);
    expect(newer).toMatchObject([{ lineId: "0", fromS: 7.2 }]);
    // Said to the end, the new ones are what plays.
    const all = after(run, ["resume", 11], ["said", 15, 13.5, 14.9]);
    expect(spokenOf(all).lines.map((one) => one.fromS)).toEqual([7.2, 13.5]);
    expect(spokenOf(all).newer).toEqual([]);
  });

  // Why this test matters: a line that went well must not make way for the bad
  // one before it, only because the next line had been begun once.
  it("never lets a half line stand before a good one", () => {
    const begun = after(
      runOf("ooo"),
      ["said", 2.05, 0.2, 2],
      ["said", 5, 2.5, 4.9],
      // The third line is begun, and then the second one said again.
      [1, 6, 5.2, 5.6],
    );
    const run = after(begun, ["said", 9, 6.5, 8.9], ["pause", 10]);
    const { lines, newer, leftOut, lengthS } = spokenOf(run);
    expect(lines.map((one) => one.fromS)).toEqual([0.2, 6.5]);
    expect(newer).toEqual([]);
    expect(leftOut).toMatchObject([{ lineId: "2", fromS: 5.2, toS: 5.6 }]);
    expect(lengthS).toBeCloseTo(4.4 + NATURAL_S, 9);
    // Where it takes nothing from a newer line it is kept.
    const kept = after(begun, ["pause", 7]);
    expect(idsOf(spokenOf(kept).lines)).toBe("012");
    expect(spokenOf(kept).leftOut).toEqual([]);
  });

  // Why this test matters: who says a line again and stops has to choose
  // between it and the old lines behind it, and wants to know before the stop.
  it("may end behind the newest line instead", () => {
    const run = after(
      runOf("ovovoo"),
      ["said", 2.05, 0.2, 2],
      ["said", 6, 4.5, 5.9],
      ["said", 10, 8.5, 9.9],
      [2, 11],
      ["said", 14, 11.5, 13.9],
    );
    const best = spokenOf(run);
    expect(best.lines.map((one) => one.fromS)).toEqual([0.2, 4.5, 8.5]);
    expect(idsOf(best.newer)).toBe("2");
    expect(best.leftOut).toEqual([]);
    const ends = spokenOf(run, "newest");
    expect(ends.lines.map((one) => one.fromS)).toEqual([0.2, 11.5]);
    expect(ends.newer).toEqual([]);
    expect(ends.leftOut).toMatchObject([{ lineId: "4", fromS: 8.5 }]);
    // It is asked for in the middle of the run, and the stop changes nothing.
    const stopped = reduce(run, { type: "end" });
    expect(spokenOf(stopped, "newest")).toEqual(ends);
    expect(spokenOf(stopped)).toEqual(best);
    expect(heardOf(run, "newest").map((one) => one.lineId)).toEqual(["1"]);
    // Where nobody went back both are the same.
    const plain = after(runOf("oo"), ["said", 2, 0.2, 1.9]);
    expect(spokenOf(plain, "newest")).toEqual(spokenOf(plain));
  });

  // Why this test matters: a line that cut in is begun again together with the
  // voice before it. Who stops in that voice has said nothing new yet.
  it("does not end with a voice that was only heard again", () => {
    const run = after(
      runOf("ovooo"),
      ["said", 2.05, 0.2, 2],
      ["cut", 3.4],
      ["said", 5, 3.5, 4.9],
      ["said", 7, 5.5, 6.9],
      [2, 8],
      ["tick", 11],
    );
    expect(run.at).toBe(2);
    expect(idsOf(spokenOf(run, "newest").lines)).toBe("023");
  });

  it("stores nothing of a run in which nothing was said", () => {
    const nothing = {
      ...{ lines: [], fromS: 0, rests: [], lengthS: 0 },
      ...{ newer: [], leftOut: [] },
    };
    expect(spokenOf(runOf("ov"))).toEqual(nothing);
    const others = after(runOf("vso", 5), ["tick", 100]);
    expect(spokenOf(others)).toEqual(nothing);
    expect(heardOf(others)).toMatchObject([{ lineId: "0", lengthS: 2 }]);
  });
});

/** A voice from 0 to 2 s that an own line cut into at 0.4, said until 0.8. */
const under = (play: string) =>
  after(runOf(play), ["cut", 0.4], ["said", 0.8, 0.45, 0.75]);

describe("a voice that an own line cut into", () => {
  // Why this test matters: the page plays the voice in the scene for as long as
  // it was heard. Who paused, went back or was through before its end never
  // heard the rest, and may want to know.
  it.each<[string, (run: ScriptRun) => ScriptRun]>([
    ["a pause", (run) => after(run, ["pause", 1, 0.85, 0.95])],
    ["a way back", (run) => after(run, ["said", 1.2], [2, 1.5])],
    ["the line anew", (run) => reduce(run, again(1.5, true))],
    ["the end", (run) => reduce(run, { type: "end", now: 1.5 })],
  ])("is told as half heard where %s stopped it", (_, stop) => {
    const run = stop(under("vooo"));
    expect(heardOf(run)).toMatchObject([{ lineId: "0", isHalf: true }]);
    // It still lies where the own line cut into it.
    const [voice] = heardOf(run);
    const { fromS, rests: pauses, lines } = spokenOf(run);
    const at = sceneSecond({ startS: 0, fromS, pauses }, lines[0]!.fromS);
    expect(at - voice!.atS).toBeCloseTo(0.45, 9);
  });

  it("is told as half heard where the play was over before it", () => {
    const run = under("vo");
    expect(run.phase).toBe("done");
    expect(heardOf(run)).toMatchObject([{ lineId: "0", isHalf: true }]);
  });

  it("is told as half heard where the line that cut in was itself left", () => {
    const run = after(runOf("vo"), ["cut", 0.4], ["pause", 1, 0.45, 0.95]);
    expect(heardOf(run)).toMatchObject([{ lineId: "0", isHalf: true }]);
    // Said again after it, the voice was heard to its end.
    const all = after(
      run,
      ["resume", 3],
      ["cut", 3.4],
      ["said", 5.5, 3.5, 5.4],
    );
    expect(heardOf(all)).toHaveLength(1);
    expect(heardOf(all)[0]).not.toHaveProperty("isHalf");
  });

  it("is told as heard once it has ended", () => {
    for (const run of [
      after(under("voo"), ["pause", 2]),
      after(under("voo"), ["said", 2.5, 1.5, 2.4]),
      after(under("vov"), ["tick", 9]),
      // Whoever comes next waits for it.
      after(under("vov"), ["tick", 2.4], ["pause", 2.5]),
    ]) {
      expect(heardOf(run)[0]).toMatchObject({ lineId: "0", lengthS: 2 });
      expect(heardOf(run)[0]).not.toHaveProperty("isHalf");
    }
  });
});

/** What is said within `leadS` of the turn, for `longS`. */
interface Step {
  readonly type: "said" | "cut" | "again" | "back" | "pause" | "wait";
  readonly leadS: number;
  readonly longS: number;
  readonly restS: number;
  readonly isWhisper: boolean;
  readonly index: number;
}
const tenths = (min: number, max: number) =>
  fc.integer({ min, max }).map((n) => n / 10);
const step: fc.Arbitrary<Step> = fc.record({
  type: fc.constantFrom(
    ...(["said", "said", "said", "said", "cut", "cut"] as const),
    ...(["again", "back", "back", "pause", "wait"] as const),
  ),
  leadS: fc.oneof(fc.constant(0), tenths(0, 40)),
  longS: tenths(4, 40),
  restS: fc.oneof(fc.constant(0), tenths(0, 40)),
  isWhisper: fc.boolean(),
  index: fc.nat({ max: 12 }),
});

/** Goes through a play as a page does. */
function walk(play: string, startS: number, steps: readonly Step[]) {
  let now = startS;
  let run = runOf(play, now);
  for (const { type, leadS, longS, restS, isWhisper, index } of steps) {
    if (run.phase !== "line") break;
    if (roleOf(run, run.at) !== "own") {
      if (type === "cut") now = run.beganS! + 0.3 + leadS / 4;
      else if (type === "said") now = run.beganS! + lengthOf(run, run.at);
      else now += leadS;
      run = reduce(run, { type: "tick", now });
      if (type === "cut") run = reduce(run, { type, now });
    }
    const isOwn = run.phase === "line" && roleOf(run, run.at) === "own";
    if (type === "cut" && !isOwn) continue;
    const fromS = (run.beganS ?? now) + leadS;
    const voice = isOwn && !isWhisper ? { fromS, toS: fromS + longS } : null;
    if (isOwn) now = Math.max(now, fromS + longS + restS);
    if (type === "back") run = reduce(run, { type, index, now, voice });
    else if (type === "again") {
      run = reduce(run, { type, now, hasSpoken: !isWhisper });
    } else if (type === "pause") {
      run = reduce(run, { type, now, voice });
      now += 0.1 + restS;
      run = reduce(run, { type: "resume", now });
    } else if (type !== "wait" && isOwn) {
      run = reduce(run, { type: "said", now, voice });
    }
  }
  return run;
}
const plays = fc
  .array(fc.constantFrom("o", "o", "v", "s"), { minLength: 1, maxLength: 12 })
  .map((all) => all.join(""));
const walks = fc.tuple(
  ...[plays, tenths(0, 30)],
  // A short one stops before the play is over.
  fc.oneof(
    fc.array(step, { maxLength: 12, size: "max" }),
    fc.array(step, { maxLength: 40, size: "max" }),
  ),
);

describe("any run at all", () => {
  it.each(["all", "newest"] as const)(
    "plays each own line once, whole and in order, and keeps every voice: %s",
    (how) => {
      const seen = {
        cuts: 0,
        newer: 0,
        rests: 0,
        done: 0,
        leftOut: 0,
        half: 0,
      };
      fc.assert(
        fc.property(walks, ([play, startS, steps]) => {
          const run = walk(play, startS, steps);
          const take = spokenOf(run, how);
          const { lines, fromS: beginS, rests, lengthS, newer, leftOut } = take;
          const heard = heardOf(run, how);
          seen.newer += newer.length;
          seen.leftOut += leftOut.length;
          seen.rests += rests.length;
          seen.done += run.phase === "done" ? 1 : 0;

          // Every line that is kept plays, or is told.
          expect(
            [...lines, ...leftOut].map((one) => Number(one.lineId)),
          ).toEqual(ownKept(run).map(({ index }) => index));
          const open = [...newer, ...leftOut];
          expect(run.phase === "done" ? open : []).toEqual([]);
          const isNewest = how === "newest";
          expect(isNewest ? newer : []).toEqual([]);
          const last = Math.max(...ownKept(run).map((one) => one.fromS), 0);
          const end = lines.at(-1)?.fromS ?? 0;
          expect(isNewest ? end : last).toBe(last);
          for (const { lineId } of isNewest ? [] : leftOut) {
            // Only a half line is left out, and only for a newer whole one.
            const half = ownKept(run).find((e) => `${e.index}` === lineId)!;
            expect(half.isHalf).toBe(true);
            expect(lines.some((one) => one.fromS >= half.toS)).toBe(true);
            seen.half += 1;
          }
          for (const one of newer) {
            const old = lines.find(({ lineId }) => lineId === one.lineId)!;
            expect(one.fromS).toBeGreaterThanOrEqual(old.toS);
          }
          // A clip takes the rests.
          expect(pausesIn(rests)).toEqual(rests);

          // Whole: in one stretch that plays as fast as it was recorded.
          const clip = { startS: 0, fromS: beginS, pauses: rests };
          // It begins with nothing that is hurried through or left out.
          const first = rests.find(({ fromS }) => fromS <= beginS);
          expect(first?.lengthS).toBe(first && first.toS - beginS);
          const stretches = stretchesOf(clip, lengthS);
          const at = lines.map(({ fromS, toS }) => {
            const atS = sceneSecond(clip, fromS);
            expect(sceneSecond(clip, toS) - atS).toBeCloseTo(toS - fromS, 6);
            expect(
              stretches.some(
                (one) =>
                  one.takeS <= fromS + 1e-6 &&
                  one.takeS + one.untilS - one.atS >= toS - 1e-6,
              ),
            ).toBe(true);
            return { fromS: atS, toS: atS + toS - fromS };
          });
          at.forEach((one, i) => {
            expect(one.fromS).toBeGreaterThanOrEqual(
              (at[i - 1]?.toS ?? 0) - 1e-6,
            );
          });
          expect(lengthS).toBeCloseTo(at.at(-1)?.toS ?? 0, 6);

          // Nobody waits long.
          const audible = [
            ...at,
            ...heard.map(({ atS, lengthS: s }) => ({
              fromS: atS,
              toS: atS + s,
            })),
          ].sort((a, b) => a.fromS - b.fromS);
          // Lines without a recording pass between them, 1 s each.
          const silentS = play.replace(/[^s]/g, "").length * (1 + 0.45);
          let endS = 0;
          for (const { fromS, toS } of audible) {
            expect(fromS - endS).toBeLessThan(0.45 + 1e-6 + silentS);
            endS = Math.max(endS, toS);
          }

          // The voices of others never lie over each other.
          heard.forEach((one, i) => {
            const before = heard[i - 1];
            if (before === undefined) return;
            expect(one.atS).toBeGreaterThan(before.atS + before.lengthS);
          });
          // An own line lies over the voice it cut into as it did on the tape.
          for (const { index, cutS, beganS, fromS } of ownKept(run)) {
            const i = lines.findIndex((one) => one.lineId === `${index}`);
            if (cutS === undefined || lines[i]?.fromS !== fromS) continue;
            const under = heard.find((one) => one.lineId === `${index - 1}`)!;
            const intoS = cutS + fromS - beganS;
            if (intoS > under.lengthS) continue;
            seen.cuts += 1;
            expect(at[i]!.fromS - under.atS).toBeCloseTo(intoS, 6);
          }
        }),
        { numRuns: 4000 },
      );
      // The property says something only where these were met.
      const { half, newer, leftOut, ...often } = seen;
      for (const n of Object.values(often)) expect(n).toBeGreaterThan(100);
      const met = how === "all" ? newer : leftOut;
      expect(met).toBeGreaterThan(80);
      expect(how === "all" ? half : 1).toBeGreaterThan(0);
    },
  );

  it("has no rests without a wait and without a second try", () => {
    fc.assert(
      fc.property(
        plays,
        fc.array(fc.tuple(tenths(4, 40), fc.nat({ max: 35 })), {
          minLength: 12,
          maxLength: 12,
        }),
        (play, said) => {
          let run = runOf(play);
          for (const [longS, leadS] of said) {
            while (run.phase === "line" && roleOf(run, run.at) !== "own") {
              const now = run.beganS! + lengthOf(run, run.at);
              run = reduce(run, { type: "tick", now });
            }
            if (run.phase !== "line") break;
            const fromS = run.beganS! + leadS / 100;
            const toS = fromS + longS;
            const voice = { fromS, toS };
            run = reduce(run, { type: "said", now: toS + 0.05, voice });
          }
          expect(run.phase).toBe("done");
          expect(spokenOf(run).rests).toEqual([]);
          // So every voice is where it was on the tape.
          const others = run.said.filter((one) => one.role === "voiced");
          heardOf(run).forEach(({ atS }, i) => {
            expect(atS).toBeCloseTo(others[i]!.beganS, 6);
          });
        },
      ),
    );
  });
});
