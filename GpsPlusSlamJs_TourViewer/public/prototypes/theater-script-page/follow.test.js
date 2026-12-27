import { describe, expect, it } from "vitest";

import { createRun, reduce, untilOwn } from "../theater-record-with-text/turns.js";
import { FOLLOWING, LEAD_S, REST_S, follow, isFree, lineAt } from "./follow.js";
import { LINES } from "./play.js";

const voiceS = Object.fromEntries(LINES.filter((l) => l.voice !== undefined).map((l) => [l.index, 4]));
const start = () => reduce(createRun({ lines: LINES, who: "jester", voiceS }), { type: "start", now: 0 });
const after = (...types) => types.reduce((state, [type, now]) => follow(state, { type, now }), FOLLOWING);

describe("which line stands at the reading height", () => {
  // Why this test matters: nothing may scroll in an own line, so the page has
  // to be there when the turn is, and not set off with it.
  it("is the own line already when its turn comes, and not much sooner", () => {
    const king = reduce(start(), { type: "said", now: 3 });
    const endS = king.beganS + 4;
    expect(untilOwn(king, endS - 1)).toBeCloseTo(1);
    expect(lineAt(king, endS - LEAD_S - 0.01)).toBe(1);
    expect(lineAt(king, endS - LEAD_S + 0.01)).toBe(2);
    expect(lineAt(reduce(king, { type: "tick", now: endS + 0.01 }), endS + 0.01)).toBe(2);
  });

  // Why this test matters: an own line may take a minute; the page stays.
  it("stays with the own line for as long as it takes", () => {
    expect(lineAt(start(), 1000)).toBe(0);
  });
});

describe("a finger on the page", () => {
  // Why this test matters: reading ahead must not be a fight with the page, and
  // the way back must need no tap.
  it("has the page until two seconds after it was let go", () => {
    const read = after(["touch", 1], ["drift", 1.1], ["lift", 5]);
    expect(isFree(after(["touch", 1], ["drift", 1.1]), 60)).toBe(true);
    expect(isFree(read, 5 + REST_S - 0.01)).toBe(true);
    expect(isFree(read, 5 + REST_S)).toBe(false);
  });

  // Why this test matters: a page thrown by a finger rolls on by itself; the two
  // seconds count from when it has come to rest.
  it("counts from the last movement of a page that rolls on", () => {
    expect(isFree(after(["touch", 1], ["drift", 1.1], ["lift", 1.2], ["drift", 2.5]), 4.4)).toBe(true);
  });

  // Why this test matters: a tap on a line to say it again must not hold the
  // page for two seconds where it is.
  it("keeps nothing waiting after a mere tap", () => {
    expect(isFree(after(["touch", 1], ["lift", 1.1]), 1.11)).toBe(false);
  });

  // Why this test matters: whoever still reads ahead when their turn comes has
  // to see their line, at once.
  it("loses the page to the own turn", () => {
    expect(isFree(after(["touch", 1], ["drift", 1.1], ["turn", 1.2]), 1.3)).toBe(false);
  });
});
