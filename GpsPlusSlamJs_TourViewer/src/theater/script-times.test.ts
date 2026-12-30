/**
 * When the others speak beside a take that was acted with the script. If a
 * line comes at another moment than it was heard, the play sounds as nobody
 * acted it; if two takes of one actor come to lie over each other, the scene
 * cannot be opened any more.
 */

import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { runOf, walk, walksOf } from "../test-support/script-walks";
import type { ScriptPart, SpokenLine } from "./play-script";
import { heardOf, spokenOf } from "./script-take";
import { timesBeside } from "./script-times";
import { voicesOf, type TakeOfLines } from "./script-voices";
import type { Retimed } from "./speech-moves";

const said = (lineId: string, fromS: number, toS: number): SpokenLine => ({
  ...{ lineId, fromS, toS, words: "Hm.", by: "tap" },
});
const take = (
  actorId: string,
  startS: number,
  lengthS: number,
  lines?: readonly SpokenLine[],
): TakeOfLines => ({
  ...{ takeId: `${actorId}${startS}`, actorId, startS, lengthS },
  ...(lines && { lines }),
});
const partsOf = (play: string): readonly ScriptPart[] => [
  { lines: runOf(play).lines },
];
const applied = (
  takes: readonly TakeOfLines[],
  times: readonly Retimed[],
): TakeOfLines[] =>
  takes.map((one) => {
    const to = times.find(({ takeId }) => takeId === one.takeId)?.to;
    if (!to) return one;
    const { pauses: _was, ...rest } = one;
    return { ...rest, ...to };
  });
/** When each line comes in the scene, to the millisecond. */
const comes = (
  takes: readonly TakeOfLines[],
  times: readonly Retimed[],
): Record<string, number> =>
  Object.fromEntries(
    [...voicesOf(applied(takes, times))].map(([id, { atS }]) => [
      id,
      Math.round(atS * 1000) / 1000,
    ]),
  );

describe("the times of the others beside a take with the script", () => {
  // Why this test matters: this is the whole point. The person spoke slower
  // than the others expected, and they waited.
  it("let each speak when its line came", () => {
    const own = take("o", 0, 9, [said("0", 0, 5), said("2", 8, 9)]);
    const other = take("v", 2, 9, [said("1", 0, 2), said("3", 3, 5)]);
    const times = timesBeside(partsOf("ovov"), own, [other]);
    expect(comes([other], times)).toEqual({ "1": 5.4, "3": 9.4 });
    expect(times).toEqual([
      {
        takeId: "v2",
        from: { startS: 2, lengthS: 9 },
        to: {
          ...{ startS: 5.4, lengthS: expect.closeTo(10, 6) },
          pauses: [{ fromS: 2, toS: 3, lengthS: expect.closeTo(2, 6) }],
        },
      },
    ]);
  });

  // Why this test matters: an undo step with changes that change nothing, and
  // a file that differs in the last digit, would come of every retake.
  it("are none where everybody speaks as before", () => {
    const own = take("o", 0, 9, [said("0", 0, 5), said("2", 7.8, 9)]);
    const other = take("v", 5.4, 5, [said("1", 0, 2), said("3", 4, 5)]);
    expect(timesBeside(partsOf("ovov"), own, [other])).toEqual([]);
  });

  // Why this test matters: an own line that cuts into another one can end in
  // the same moment as that. If the last digit decides then who is answered,
  // the play changes each time it is opened.
  it("stay the same where an own line and the voice it cut into end at once", () => {
    const own = take("o", 0, 11.450000000000001, [
      ...[said("0", 0, 3.7), said("1", 3.7, 6.7)],
      said("4", 10.950000000000001, 11.450000000000001),
    ]);
    const others = [
      take("v", 0.3, 4.62, [said("2", 0.3, 2.3), said("3", 2.32, 4.32)]),
      take("w", 0.02, 2.04, [said("5", 0.02, 2.02)]),
    ];
    const parts = partsOf("oovvowo");
    const after = applied(others, timesBeside(parts, own, others));
    expect(timesBeside(parts, own, after)).toEqual([]);
  });

  // Why this test matters: nobody knows what is said in an improvised take, so
  // there is no moment to which it belongs.
  it("leave a take without lines alone", () => {
    const own = take("o", 0, 9, [said("0", 0, 5)]);
    const other = take("v", 2, 9);
    expect(timesBeside(partsOf("ov"), own, [other])).toEqual([]);
    const { lines: _none, ...improvised } = own;
    const later = take("w", 2, 9, [said("1", 0, 2)]);
    expect(timesBeside(partsOf("ow"), improvised, [later])).toEqual([]);
  });

  // Why this test matters: somebody stops after the first line. What was set
  // by hand behind it stays as it was, but does not begin too early.
  it("move all behind the last own line in one", () => {
    const own = take("o", 0, 5, [said("0", 0, 5)]);
    const v = take("v", 2, 9, [said("1", 0, 2), said("4", 7, 9)]);
    const w = take("w", 6, 2, [said("3", 0, 2)]);
    const times = timesBeside(partsOf("ovovwv"), own, [v, w]);
    expect(comes([v, w], times)).toEqual({ "1": 5.4, "3": 9.4, "4": 12.4 });
  });

  // Why this test matters: takes of one actor that lie over each other make
  // the scene unreadable, and with it everything in it is lost.
  it("leave an actor alone for whom there is no room", () => {
    const own = take("o", 0, 9, [said("0", 0, 9)]);
    const line = take("v", 2, 2, [said("1", 0, 2)]);
    const improvised = take("v", 5, 9);
    const w = take("w", 5, 2, [said("2", 0, 2)]);
    const times = timesBeside(partsOf("ovw"), own, [line, improvised, w]);
    expect(times.map(({ takeId }) => takeId)).toEqual(["w5"]);
  });

  // Why this test matters: a voice at the very start of the play cannot have a
  // quiet second before it.
  it("shorten the quiet before a line at the start of the play", () => {
    const own = take("o", 0, 4, [said("1", 3, 4)]);
    const other = take("v", 4, 5, [said("0", 2, 4)]);
    const times = timesBeside(partsOf("vo"), own, [other]);
    expect(comes([other], times)).toEqual({ "0": 0.001 });
    expect(times[0]?.to.startS).toBe(0);
  });

  // Why this test matters: two lines that were said in one breath have no quiet
  // between them that could last longer. To part them would cut a word.
  it("keep two lines together that follow at once on the recording", () => {
    const own = take("o", 0, 4, [said("0", 0, 4)]);
    const other = take("v", 0, 4, [said("1", 0, 2), said("2", 2, 4)]);
    const times = timesBeside(partsOf("ovv"), own, [other]);
    expect(comes([other], times)).toEqual({ "1": 4.4, "2": 6.4 });
    expect(times[0]?.to).not.toHaveProperty("pauses");
  });

  // Why this test matters: no take of a scene may end later than this second.
  it("are none where the scene would become too long to be kept", () => {
    const own = take("o", 0, 100, [said("0", 0, 100)]);
    const other = take("v", 3500, 90, [said("1", 0, 2)]);
    const late = take("v", 1, 3550, [said("1", 0, 2)]);
    expect(timesBeside(partsOf("ov"), own, [other])).toHaveLength(1);
    expect(timesBeside(partsOf("ov"), own, [late])).toEqual([]);
  });

  /** The takes of two others, spoken one line after the other with quiet
   *  around them, somewhere in the scene. */
  const others = (play: string, rests: readonly number[]): TakeOfLines[] =>
    ["v", "w"].flatMap((actorId, n) => {
      let s = 0;
      const lines = [...play].flatMap((who, i) => {
        if (who !== actorId) return [];
        const fromS = s + rests[i % rests.length]!;
        s = fromS + 2;
        return [said(`${i}`, fromS, s)];
      });
      const lengthS = s + rests[n]!;
      return lines.length > 0 ? [take(actorId, rests[n]!, lengthS, lines)] : [];
    });

  // Why this test matters: when the page is opened again only the take is left
  // to tell when the others spoke, not the run. Both have to say the same, or
  // the play changes with a reload.
  it("are those at which they were heard, in any run", () => {
    fc.assert(
      fc.property(
        walksOf("oovws"),
        fc.array(fc.constantFrom(0.02, 0.3, 1, 4), { minLength: 2 }),
        ([play, startS, steps], rests) => {
          const run = walk(play, startS, steps);
          const { fromS, rests: pauses, lengthS, lines } = spokenOf(run);
          fc.pre(lines.length > 0);
          const own = {
            ...take("o", 0, lengthS, lines),
            ...{ fromS, pauses },
          };
          const takes = others(play, rests);
          const times = timesBeside(partsOf(play), own, takes);
          const after = applied(takes, times);
          const voices = voicesOf(after);
          const last = Number(lines.at(-1)!.lineId);
          for (const { lineId, atS } of heardOf(run)) {
            if (Number(lineId) > last) continue;
            const isNear = Math.abs(voices.get(lineId)!.atS - atS) <= 0.11;
            expect([lineId, voices.get(lineId)!.atS, atS, isNear]).toEqual([
              ...[lineId, voices.get(lineId)!.atS, atS],
              true,
            ]);
          }
          // Every voice is still heard, as fast as it was recorded.
          const was = voicesOf(takes);
          expect(voices.size).toBe(was.size);
          for (const [id, { lengthS: longS }] of voices) {
            expect(longS).toBeCloseTo(was.get(id)!.lengthS, 6);
          }
          // Done once more nothing changes.
          expect(timesBeside(partsOf(play), own, after)).toEqual([]);
        },
      ),
    );
  });
});
