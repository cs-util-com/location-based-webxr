import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { countSounds, secondsOf } from "./pace.js";
import { LINES } from "./play.js";
import { COUNT_S, OVERLAP_S, createRun, lengthOf, rateIn, reduce, roleOf, turnIn } from "./run.js";

const line = (index, who, text, more = {}) => ({ index, part: 0, who, text, ...more });
const SMALL = [
  line(0, "king", "One two three four five six"),
  line(1, "jester", "One two three"),
  line(2, "squirrel", "One two three four five six"),
  line(3, "king", "One two three"),
  line(4, "jester", "One two three", { part: 1 }),
];
const small = (more = {}) => createRun({ lines: SMALL, who: "king", voiceS: { 1: 2.5 }, way: "tap", ...more });

/** Through the card and the count-in, to the first line at second 10. */
const begun = (state, now = 10 - COUNT_S) => {
  const counting = reduce(state, { type: "start", now });
  return reduce(counting, { type: "tick", now: now + COUNT_S });
};
const act = (state, ...actions) => actions.reduce(reduce, state);
const heardOf = (fromS, toS) => ({ fromS, toS, saidS: toS - fromS });

describe("running through the lines", () => {
  it("counts in before a part and then shows its first line", () => {
    const counting = reduce(small(), { type: "start", now: 5 });
    expect(counting.phase).toBe("count");
    expect(reduce(counting, { type: "tick", now: 5 + COUNT_S - 0.1 }).phase).toBe("count");
    expect(begun(small())).toMatchObject({ phase: "line", at: 0, beganS: 10 });
  });

  it("knows whose voice is there, whose is not, and which are the person's", () => {
    const run = createRun({ lines: LINES, who: "king", voiceS: { 2: 1, 4: 1, 10: 1, 12: 1, 15: 1 }, way: "tap" });
    expect([0, 1, 2, 6].map((i) => roleOf(run, LINES[i]))).toEqual(["own", "silent", "voiced", "cue"]);
  });

  // Why this test matters: "it waits for you" and "tap" promise that no clock
  // ends an own line.
  it.each(["waits", "tap"])("never ends an own line by the clock: %s", (way) => {
    const later = reduce(begun(small({ way })), { type: "tick", now: 500 });
    expect(later).toMatchObject({ phase: "line", at: 0 });
  });

  it("goes on by itself at a fixed pace, after the estimated time", () => {
    const run = begun(small({ way: "pace" }));
    const lengthS = secondsOf(SMALL[0].text);
    expect(reduce(run, { type: "tick", now: 10 + lengthS - 0.1 }).at).toBe(0);
    expect(reduce(run, { type: "tick", now: 10 + lengthS + 0.1 }).at).toBe(1);
  });

  it("gives a recorded line the time of its voice, a silent one its estimate", () => {
    const run = small();
    expect(lengthOf(run, SMALL[1])).toBe(2.5);
    expect(lengthOf(run, SMALL[2])).toBeCloseTo(secondsOf(SMALL[2].text), 1);
    // One word is over before anybody has read it.
    expect(lengthOf(run, line(2, "squirrel", "No."))).toBe(1);
  });

  // Why this test matters: a phone that stood still for a moment (a call, a
  // slow picture) must not skip the own line that came in the meantime.
  it("stops at the own line however late it looks", () => {
    const run = act(begun(small()), { type: "next", now: 12 }, { type: "tick", now: 300 });
    expect(run).toMatchObject({ phase: "line", at: 3 });
  });

  it("shows a card before each part, and is done after the last line", () => {
    const run = act(begun(small()), { type: "next", now: 12 }, { type: "tick", now: 60 }, { type: "next", now: 61 });
    expect(run).toMatchObject({ phase: "part", at: 4 });
    expect(reduce(begun(run, 70), { type: "tick", now: 90 }).phase).toBe("done");
  });
});

describe("going back and stopping", () => {
  it("goes back one line and forgets what was made of it", () => {
    const run = act(begun(small()), { type: "next", now: 12 }, { type: "back", now: 13 });
    expect(run).toMatchObject({ at: 0, beganS: 13, attempts: [], backs: 1 });
  });

  // Why this test matters: the card of a part lies between its first line and
  // the part before; going back there would lose the person's place.
  it("begins the first line of a part again instead of leaving the part", () => {
    expect(reduce(begun(small()), { type: "back", now: 20 })).toMatchObject({ phase: "line", at: 0, beganS: 20 });
  });

  it("begins the line at hand again after a stop", () => {
    const stopped = act(begun(small()), { type: "next", now: 12 }, { type: "pause" });
    expect(reduce(stopped, { type: "tick", now: 99 })).toBe(stopped);
    expect(reduce(stopped, { type: "resume", now: 100 })).toMatchObject({ phase: "line", at: 1, attempts: [{ index: 0 }] });
  });
});

describe("one line that falls into another", () => {
  const cut = [
    line(0, "king", "One two three four five six seven eight nine"),
    line(1, "squirrel", "One two three", { cutsIn: true }),
  ];

  it("lets the person fall into a recorded line before it ends", () => {
    const run = begun(createRun({ lines: cut, who: "squirrel", voiceS: { 0: 4 }, way: "tap" }));
    // The first line of a part has no pause ahead of it.
    expect(reduce(run, { type: "tick", now: 10 + 4 - OVERLAP_S - 0.05 }).at).toBe(0);
    const mine = reduce(run, { type: "tick", now: 10 + 4 - OVERLAP_S + 0.05 });
    expect(mine.at).toBe(1);
    // The voice is still heard to its end.
    expect(mine.attempts[0].toS).toBeCloseTo(14);
  });

  // Why this test matters: a line that somebody cuts off was not said in
  // full, so its time says nothing about the person's rate.
  it("does not learn a rate from a line that was cut off", () => {
    const run = begun(createRun({ lines: cut, who: "king", voiceS: { 1: 2 }, way: "waits" }));
    const next = reduce(run, { type: "said", now: 12, heard: heardOf(10.2, 12) });
    expect(next.attempts[0].sample).toBeNull();
    expect(next.attempts[0].toS).toBeCloseTo(12 + OVERLAP_S);
  });
});

describe("what is kept of an own line", () => {
  it("cuts it to the voice, not to the wait around it", () => {
    const run = act(begun(small({ way: "waits" })), { type: "said", now: 16, heard: heardOf(12, 15) });
    const [own] = run.attempts;
    expect(own.by).toBe("voice");
    expect(own.fromS).toBeGreaterThan(11.7);
    expect(own.fromS).toBeLessThan(12);
    expect(own.toS).toBeGreaterThan(15);
    expect(own.toS).toBeLessThan(15.5);
  });

  it("takes the person's own rate after three own lines", () => {
    const lines = [0, 1, 2, 3].map((i) => line(i, "king", "One two three four five six"));
    let run = begun(createRun({ lines, who: "king", way: "waits" }));
    const sounds = countSounds(lines[0].text);
    for (let i = 0; i < 3; i++) {
      expect(rateIn(run)).toBe(6);
      const from = run.beganS;
      run = reduce(run, { type: "said", now: from + 5, heard: heardOf(from + 1, from + 4) });
    }
    expect(rateIn(run)).toBeCloseTo(sounds / 3);
  });

  // Why this test matters: at a fixed pace without a microphone the line's
  // length IS the estimate; learning from it would only confirm it.
  it("learns nothing from the clock at a fixed pace", () => {
    const run = reduce(begun(small({ way: "pace" })), { type: "tick", now: 15 });
    expect(run.attempts[0].sample).toBeNull();
  });
});

describe("how long until the person's turn", () => {
  it("counts the lines and seconds that are left", () => {
    const run = act(begun(small()), { type: "next", now: 12 });
    const turn = turnIn(run, run.beganS);
    expect(turn.lines).toBe(2);
    expect(turn.seconds).toBeCloseTo(2.5 + lengthOf(run, SMALL[2]), 0);
    expect(turnIn(run, run.beganS + 1).seconds).toBeCloseTo(turn.seconds - 1);
  });

  it("is null while it is the person's turn, and when none comes any more", () => {
    expect(turnIn(begun(small()), 10)).toBeNull();
    const last = act(begun(small()), { type: "next", now: 12 }, { type: "tick", now: 60 }, { type: "next", now: 61 });
    expect(turnIn(begun(last, 70), 73)).toBeNull();
  });
});

// Why this test matters: a person taps when it was not expected. Whatever they
// do, the place in the text is never lost and no line is kept twice.
it("keeps its order under any taps at any time", () => {
  const heard = fc.option(fc.constant(true), { nil: null });
  const step = fc.record({
    type: fc.constantFrom("start", "tick", "tick", "next", "next", "said", "back", "pause", "resume", "way"),
    after: fc.double({ min: 0, max: 8, noNaN: true }),
    way: fc.constantFrom("waits", "pace", "tap"),
    heard,
  });
  fc.assert(
    fc.property(fc.constantFrom("king", "jester", "squirrel"), fc.array(step, { maxLength: 80, size: "max" }), (who, steps) => {
      const voiceS = Object.fromEntries(LINES.map((l) => [l.index, 2]));
      let run = createRun({ lines: LINES, who, voiceS, way: "waits" });
      let now = 0;
      for (const { after, type, way, heard: isHeard } of steps) {
        now += after;
        run = reduce(run, { type, now, way, heard: isHeard && heardOf(now - after / 2, now) });
        expect(run.at).toBeLessThanOrEqual(LINES.length);
        expect(run.attempts.map((a) => a.index)).toEqual(LINES.slice(0, run.at).map((l) => l.index));
        const tooShort = run.attempts.filter((a) => a.toS <= a.fromS);
        const tooEarly = run.attempts.filter((a, i) => i > 0 && a.fromS < run.attempts[i - 1].toS - OVERLAP_S - 1e-9);
        expect({ tooShort, tooEarly }).toEqual({ tooShort: [], tooEarly: [] });
      }
    }),
  );
});
