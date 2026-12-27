import { describe, expect, it } from "vitest";

import { FIGURES, LINES, PARTS, RECORDED } from "./play.js";
import { pausesS } from "./pace.js";

const LEAD = Object.keys(FIGURES);

describe("the play", () => {
  // Why this test matters: the person's own rate is learned from three own
  // lines, so a figure with fewer than four never shows it at work.
  it("gives every figure at least four lines", () => {
    for (const who of LEAD) expect(LINES.filter((l) => l.who === who).length).toBeGreaterThanOrEqual(4);
  });

  // Why this test matters: these three are what a prompter gets wrong first,
  // so whichever figure is acted has to meet them.
  it("holds a question, a written pause and one line that cuts in", () => {
    expect(LINES.filter((l) => l.who === "player")).toHaveLength(1);
    expect(LINES.filter((l) => pausesS(l.text) > 0)).toHaveLength(1);
    expect(LINES.filter((l) => l.cutsIn)).toHaveLength(1);
  });

  // Why this test matters: a cut that nobody hears teaches nothing about it.
  it("lets the person hear or be the one who cuts in, and the one cut off", () => {
    const cut = LINES.find((l) => l.cutsIn);
    const ahead = LINES[cut.index - 1];
    expect(ahead.part).toBe(cut.part);
    for (const me of ["king", "squirrel"]) {
      const pair = [cut.who, ahead.who].filter((who) => who !== me);
      expect(pair).toEqual([RECORDED[me]]);
    }
  });

  // Why this test matters: a part without a line of the acted figure would be
  // three taps for nothing.
  it("has every figure in every part", () => {
    PARTS.forEach((_, part) => {
      for (const who of LEAD) expect(LINES.some((l) => l.part === part && l.who === who)).toBe(true);
    });
  });
});
