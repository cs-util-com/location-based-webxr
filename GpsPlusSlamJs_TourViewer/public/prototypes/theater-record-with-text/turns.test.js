import { describe, expect, it } from "vitest";

import { LINES } from "./play.js";
import {
  BREATH_S,
  canCut,
  createRun,
  lengthOf,
  nextOf,
  ownKept,
  reduce,
  roleOf,
  soundingAt,
  untilOwn,
} from "./turns.js";

const voiceS = { 1: 4, 4: 5, 7: 3, 9: 3.5, 12: 4 };
const start = (now = 10) => reduce(createRun({ lines: LINES, who: "jester", voiceS }), { type: "start", now });
const heard = (fromS, toS) => ({ fromS, toS });
/** The first own line said from 11 to 13, tapped at 14. */
const afterFirst = () => reduce(start(), { type: "said", now: 14, voice: heard(11, 13) });

describe("whose turn it is", () => {
  // Why this test matters: a line without a recorded voice must never be taken
  // for one that sounds, or the page would wait for a silence to end.
  it("knows own, voiced and silent lines", () => {
    const run = start();
    expect(LINES.slice(0, 4).map((l) => roleOf(run, l))).toEqual(["own", "voiced", "own", "silent"]);
  });

  // Why this test matters: a first line of one's own has nobody to wait for:
  // the recording runs at once, without a count.
  it("begins with the own first line at once", () => {
    expect(start(10)).toMatchObject({ phase: "line", at: 0, beganS: 10 });
  });

  // Why this test matters: this is the promise of the page. Whoever speaks in
  // their own time must never lose the line to a clock.
  it("waits with an own line, however long it takes", () => {
    const run = start();
    expect(reduce(run, { type: "tick", now: 100000 })).toBe(run);
  });

  // Why this test matters: a second tap by a nervous thumb must not throw the
  // King's line away, nor count as done for a line that has just come.
  it("takes a tap only on an own line that has been there for a moment", () => {
    const run = start(10);
    expect(reduce(run, { type: "said", now: 10.1 })).toBe(run);
    const king = afterFirst();
    expect(king.at).toBe(1);
    expect(reduce(king, { type: "said", now: 16 })).toBe(king);
  });

  // Why this test matters: the King answers a breath after the tap, plays as
  // long as his voice is, and then it is the person's turn by itself.
  it("plays the voice and then gives the turn", () => {
    const king = afterFirst();
    expect(king.beganS).toBeCloseTo(14 + BREATH_S);
    const endS = 14 + BREATH_S + 4;
    expect(reduce(king, { type: "tick", now: endS - 0.01 }).at).toBe(1);
    expect(reduce(king, { type: "tick", now: endS + 0.02 })).toMatchObject({ at: 2, beganS: endS });
  });

  // Why this test matters: two lines of others follow each other without a tap,
  // the unrecorded one at four syllables a second.
  it("passes a silent line at the estimated pace", () => {
    let run = reduce(afterFirst(), { type: "tick", now: 19 });
    run = reduce(run, { type: "said", now: 22, voice: heard(19.5, 21) });
    expect(run.at).toBe(3);
    // Crowns have no legs. I checked: 6 groups of vowels.
    expect(lengthOf(run, LINES[3])).toBeGreaterThan(1);
    const toKing = reduce(run, { type: "tick", now: run.beganS + lengthOf(run, LINES[3]) + 0.01 });
    expect(toKing.at).toBe(4);
  });

  // Why this test matters: the hint before one's turn and "what comes next"
  // are read from here.
  it("says when the own line comes and who is next", () => {
    const king = afterFirst();
    expect(untilOwn(king, king.beganS)).toBeCloseTo(4);
    expect(nextOf(king).index).toBe(2);
    expect(untilOwn(start(), 12)).toBeNull();
  });

  // Why this test matters: after the last line there is no further tap to make.
  it("is done after the last line", () => {
    let run = start(0);
    let now = 0;
    while (run.phase === "line") {
      now += 1;
      run =
        roleOf(run, LINES[run.at]) === "own"
          ? reduce(run, { type: "said", now, voice: null })
          : reduce(run, { type: "tick", now });
    }
    expect(run.phase).toBe("done");
    expect(run.said.map((e) => e.index)).toEqual(LINES.map((l) => l.index));
  });
});

describe("saying a line again", () => {
  // Why this test matters: "again" is mostly wanted when the King has begun to
  // answer: it must lead back to the own line, not to the King's.
  it("goes back from the King to the line just said", () => {
    const run = reduce(afterFirst(), { type: "again", now: 16, hasSpoken: false });
    expect(run).toMatchObject({ phase: "line", at: 0, beganS: 16, said: [] });
  });

  // Why this test matters: a slip of the tongue in the middle of a line.
  it("begins the line at hand anew once something was said", () => {
    const mine = reduce(afterFirst(), { type: "tick", now: 19 });
    expect(reduce(mine, { type: "again", now: 21, hasSpoken: true })).toMatchObject({ at: 2, beganS: 21 });
    expect(reduce(mine, { type: "again", now: 21, hasSpoken: false })).toMatchObject({ at: 0, beganS: 21 });
  });

  // Why this test matters: a tap on "again" by mistake, and then a stop, must
  // not cost the line that was good.
  it("keeps the old try until the new one is said", () => {
    const again = reduce(afterFirst(), { type: "again", now: 16, hasSpoken: false });
    const ended = reduce(reduce(again, { type: "pause", now: 17 }), { type: "end" });
    expect(ended.said[0]).toMatchObject({ index: 0, fromS: 11, toS: 13 });
    const renewed = reduce(again, { type: "said", now: 20, voice: heard(17, 19) });
    expect(ownKept(renewed)).toHaveLength(1);
    expect(renewed.said[0]).toMatchObject({ fromS: 17, toS: 19 });
  });
});

describe("stopping", () => {
  // Why this test matters: whoever stops in the middle of a line has said half
  // of it, and it may be the half they want.
  it("keeps the half line of an own turn", () => {
    const mine = reduce(afterFirst(), { type: "tick", now: 19 });
    const stopped = reduce(mine, { type: "pause", now: 21, voice: heard(19.5, 20.5) });
    expect(stopped.phase).toBe("paused");
    expect(ownKept(reduce(stopped, { type: "end" }))).toHaveLength(2);
    // Going on says the line again; the half one waits in reserve.
    const on = reduce(stopped, { type: "resume", now: 30 });
    expect(on).toMatchObject({ phase: "line", at: 2, beganS: 30 });
    expect(ownKept(on)).toHaveLength(2);
  });

  // Why this test matters: a whole try said before is worth more than the first
  // words of the next one.
  it("does not put half a line in place of a whole one", () => {
    const again = reduce(afterFirst(), { type: "again", now: 16, hasSpoken: false });
    const ended = reduce(reduce(again, { type: "pause", now: 18, voice: heard(17, 17.5) }), { type: "end" });
    expect(ended.said[0]).toMatchObject({ fromS: 11, toS: 13 });
  });
});

/** The King speaks from 14.35 to 18.35; the own line cuts in at 16.35. */
const cutIn = () => reduce(afterFirst(), { type: "cut", now: 16.35 });

describe("cutting in", () => {
  // Why this test matters: one tap must give the turn at once, and the voice it
  // cuts into must stay whole: both are heard over each other afterwards.
  it("begins the own line at once and lets the voice speak on to its end", () => {
    const run = cutIn();
    expect(run).toMatchObject({ phase: "line", at: 2, beganS: 16.35 });
    expect(run.cutS).toBeCloseTo(2);
    expect(run.said[1]).toMatchObject({ index: 1, role: "voiced" });
    expect(run.said[1].endS).toBeCloseTo(18.35);
    expect(soundingAt(run, 17).index).toBe(1);
    expect(soundingAt(run, 18.4)).toBeNull();
  });

  // Why this test matters: the mouth of the figure goes by it. Whoever only
  // comes next must not move it, neither in the breath before the line nor
  // instead of the voice that still sounds.
  it("tells the voice that sounds, not the one that comes next", () => {
    expect(soundingAt(afterFirst(), 14.1)).toBeNull();
    expect(soundingAt(afterFirst(), 14.35).index).toBe(1);
    const run = reduce(cutIn(), { type: "said", now: 17, voice: heard(16.4, 16.9) });
    expect(run.at).toBe(3);
    expect(soundingAt(run, 17.1).index).toBe(1);
    expect(soundingAt(run, 18.4)).toBeNull();
  });

  // Why this test matters: a figure without a recording cannot be heard, so
  // there is nothing to cut into; the same with a voice that somebody else
  // follows, and with one's own line.
  it("is possible only in a voice that the own line follows", () => {
    expect(canCut(start())).toBe(false);
    expect(canCut(afterFirst())).toBe(true);
    let run = reduce(cutIn(), { type: "said", now: 20, voice: heard(17, 19) });
    expect(roleOf(run, LINES[run.at])).toBe("silent");
    expect(canCut(run)).toBe(false);
    expect(reduce(run, { type: "cut", now: 21 })).toBe(run);
    run = reduce(run, { type: "tick", now: run.beganS + lengthOf(run, LINES[3]) + 0.5 });
    expect(run.at).toBe(4);
    expect(canCut(run)).toBe(false);
  });

  // Why this test matters: a thumb that taps twice at the end of its own line
  // would otherwise cut the answer off before a word of it was heard.
  it("does not take the second tap of a nervous thumb", () => {
    const king = afterFirst();
    expect(reduce(king, { type: "cut", now: 14.2 })).toBe(king);
    expect(reduce(king, { type: "cut", now: king.beganS + 0.1 })).toBe(king);
  });

  // Why this test matters: a short line thrown in is over before the voice is.
  // Whoever comes next must not speak into it, nor silence it.
  it("lets nobody else begin before the voice has ended", () => {
    const run = reduce(cutIn(), { type: "said", now: 17, voice: heard(16.4, 16.9) });
    expect(run.at).toBe(3);
    expect(run.beganS).toBeCloseTo(18.35 + BREATH_S);
    expect(run.said[2].cutS).toBeCloseTo(2);
  });

  // Why this test matters: an overlap can only be tried again together with the
  // voice it lies over. The old try stays until the new one is said.
  it("is said again together with the line it cut into", () => {
    for (const hasSpoken of [true, false]) {
      expect(reduce(cutIn(), { type: "again", now: 18, hasSpoken })).toMatchObject({ at: 1, beganS: 18, cutS: null });
    }
    const said = reduce(cutIn(), { type: "said", now: 20, voice: heard(17, 19) });
    const again = reduce(said, { type: "again", now: 21 });
    expect(again).toMatchObject({ at: 1, beganS: 21 });
    expect(ownKept(again).map((e) => e.index)).toEqual([0, 2]);
  });

  // Why this test matters: a stop silences the voice, so going on in the middle
  // of the overlap would be a different scene.
  it("goes on with the voice after a stop", () => {
    const stopped = reduce(cutIn(), { type: "pause", now: 18, voice: heard(17, 17.8) });
    expect(stopped).toMatchObject({ phase: "paused", at: 1 });
    expect(ownKept(stopped).map((e) => e.index)).toEqual([0, 2]);
    expect(reduce(stopped, { type: "resume", now: 30 })).toMatchObject({ at: 1, beganS: 30, cutS: null });
  });
});

describe("going back to a line", () => {
  const farther = () => {
    let run = reduce(afterFirst(), { type: "tick", now: 19 });
    run = reduce(run, { type: "said", now: 22, voice: heard(19.5, 21) });
    return run;
  };

  // Why this test matters: one tap on an earlier line and nothing asked. It is
  // only safe because every old try is kept until a new one replaces it.
  it("says everything from there again and keeps the old tries", () => {
    const back = reduce(farther(), { type: "back", index: 0, now: 23 });
    expect(back).toMatchObject({ phase: "line", at: 0, beganS: 23, said: [] });
    expect(ownKept(back).map((e) => e.index)).toEqual([0, 2]);
    const renewed = reduce(back, { type: "said", now: 26, voice: heard(24, 25) });
    expect(ownKept(renewed).map((e) => e.fromS)).toEqual([24, 19.5]);
  });

  // Why this test matters: the tap may come in the middle of an own line, also
  // by mistake. What was said of it is nowhere else.
  it("keeps the half of the line that was being said", () => {
    const back = reduce(afterFirst(), { type: "tick", now: 19 });
    expect(back).toMatchObject({ phase: "line", at: 2 });
    const run = reduce(back, { type: "back", index: 0, now: 21, voice: heard(19.5, 20.5) });
    expect(ownKept(run)).toMatchObject([{ index: 0 }, { index: 2, fromS: 19.5, toS: 20.5 }]);
  });

  // Why this test matters: a tap on a line of others, or on one still to come,
  // is a finger that wanted to scroll.
  it("goes to no line that was not said, and to none of the others", () => {
    const run = farther();
    for (const index of [1, 3, 6, 99]) expect(reduce(run, { type: "back", index, now: 23 })).toBe(run);
  });
});
