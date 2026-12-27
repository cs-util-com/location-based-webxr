/**
 * Who is heard while somebody is acted with the text. A mistake here plays a
 * figure that is not in the play any more, waits for a voice that never comes,
 * or puts words into the mouth of a figure without asking.
 */

import { describe, expect, it } from "vitest";
import { NEW_SCENE, type TheaterScene } from "../theater-document";
import type { SpokenLine } from "./play-script";
import {
  expectedS,
  heardTakes,
  improvisedIn,
  isInText,
  reachedBy,
  runFor,
} from "./script-acting";
import { roleOf } from "./script-turns";

type Take = TheaterScene["takes"][number];
const said = (lineId: string, fromS: number, toS: number): SpokenLine => ({
  ...{ lineId, fromS, toS, words: "Hm.", by: "tap" },
});
const take = (
  actorId: string,
  takeId: string,
  more: Partial<Take> = {},
): Take => ({
  ...{ takeId, actorId, startS: 0, lengthS: 9, againId: null, status: "kept" },
  ...more,
});
const play = (who: readonly string[], ...takes: Take[]): TheaterScene => ({
  ...NEW_SCENE,
  parts: [
    {
      lines: who.map((actorId, i) => ({
        ...{ id: `${i}`, actorId, text: "Hm." },
      })),
    },
  ],
  takes,
});
const jester = take("jester", "j", { lines: [said("1", 2, 5)] });

describe("the text as somebody acts it", () => {
  // Why this test matters: everybody else goes on improvising as before.
  it("is only for who has a line in it", () => {
    const scene = play(["king", "jester"]);
    expect(isInText(scene, "king")).toBe(true);
    for (const actorId of ["squirrel", null]) {
      expect(isInText(scene, actorId)).toBe(false);
      expect(runFor(scene, actorId)).toBeNull();
    }
    expect(runFor(NEW_SCENE, "king")).toBeNull();
  });

  // Why this test matters: a line that somebody typed and did not take over yet
  // is no line of the play.
  it("is the one that was taken over, not the one that is written", () => {
    const scene = { ...play(["king"]), typed: "KING: Hm.\nKING: Oh." };
    expect(runFor(scene, "king")?.lines).toHaveLength(1);
    expect(runFor({ ...NEW_SCENE, typed: "KING: Hm." }, "king")).toBeNull();
  });

  // Why this test matters: the recording of a figure that was taken out, or of
  // an own older take, must not be waited for. Such a line runs by estimate.
  it("is heard from the kept takes of the others in the play", () => {
    const own = take("king", "k", { lines: [said("0", 0, 1)] });
    const binned = take("squirrel", "s", {
      ...{ status: "deleted", lines: [said("2", 0, 4)] },
    });
    const gone = take("ghost", "g", { lines: [said("3", 0, 4)] });
    const scene = play(
      ["king", "jester", "squirrel", "ghost", "nobody"],
      ...[own, jester, binned, gone],
    );
    expect(heardTakes(scene, "king")).toEqual([jester]);
    const run = runFor(scene, "king")!;
    expect(run.voiceS).toEqual({ "1": 3 });
    expect(run.lines.map((_, i) => roleOf(run, i))).toEqual([
      ...["own", "voiced", "silent", "silent", "silent"],
    ]);
  });

  // Why this test matters: a take is limited, and the person wants to know
  // before the third minute how far it goes.
  it("tells how long it takes and how far a take goes", () => {
    const run = runFor(play(["king", "jester", "king"], jester), "king")!;
    expect(expectedS(run)).toBeCloseTo(1 + 0.35 + 3 + 0.35 + 1, 6);
    expect(reachedBy(run, 0.5)).toBe(-1);
    expect(reachedBy(run, 4.5)).toBe(1);
    expect(reachedBy(run, 100)).toBe(2);
  });
});

describe("a figure that was improvised", () => {
  const improvised = take("jester", "j");
  const scene = play(["king", "jester", "jester"], improvised);
  const two = [
    { fromS: 1, toS: 2 },
    { fromS: 4, toS: 6 },
  ];

  // Why this test matters: the same number says little, so the pairs are only
  // an offer; and a wrong order would let every answer be another one.
  it("gets its lines in order when it has as many speeches", () => {
    expect(improvisedIn(scene, "king", { j: two })).toEqual([
      {
        actorId: "jester",
        match: {
          takeId: "j",
          lines: [
            { ...said("1", 1, 2), by: "hand" },
            { ...said("2", 4, 6), by: "hand" },
          ],
        },
      },
    ]);
  });

  // Why this test matters: a speech that nobody hears any more would take the
  // line of the next one, and the last line would have no voice.
  it("counts only the speeches that are still heard in the take", () => {
    const three = [...two, { fromS: 7, toS: 8.5 }];
    const linesOf = (more: Partial<Take>) =>
      improvisedIn({ ...scene, takes: [{ ...improvised, ...more }] }, "king", {
        j: three,
      })[0]!.match?.lines.map((line) => line.fromS);
    expect(linesOf({})).toBeUndefined();
    expect(linesOf({ lengthS: 6.2 })).toEqual([1, 4]);
    const silenced = { fromS: 3.8, toS: 6.2, lengthS: 2.4 };
    expect(linesOf({ pauses: [silenced] })).toEqual([1, 7]);
  });

  // Why this test matters: a guess would put the words of one line under the
  // next. It is said that the figure is silent instead.
  it("stays silent with any other number, and while it was not read", () => {
    const silent = [{ actorId: "jester", match: null }];
    for (const speeches of [{ j: [two[0]!] }, { j: null }, {}]) {
      expect(improvisedIn(scene, "king", speeches)).toEqual(silent);
    }
    const again = take("jester", "j2", { startS: 20 });
    const more = { ...scene, takes: [improvised, again] };
    expect(improvisedIn(more, "king", { j: two })).toEqual(silent);
  });

  // Why this test matters: a question about a figure that says nothing in the
  // text, or that has its lines already, would only be in the way.
  it("is nobody without a line, and nobody who has lines", () => {
    expect(improvisedIn(play(["king"], improvised), "king", {})).toEqual([]);
    const lined = play(["king", "jester"], jester);
    expect(improvisedIn(lined, "king", {})).toEqual([]);
    expect(improvisedIn(scene, "jester", {})).toEqual([]);
  });
});
