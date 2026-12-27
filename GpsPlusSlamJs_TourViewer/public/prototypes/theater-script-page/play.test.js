import { describe, expect, it } from "vitest";

import { wordsOf } from "../theater-prompter/pace.js";
import { canCut, createRun, roleOf } from "../theater-record-with-text/turns.js";
import { LINES } from "./play.js";
import { piecesOf } from "./script-text.js";

describe("the play of this page", () => {
  // Why this test matters: the page is judged by what the play holds. A change
  // of the text could silently take the case away that somebody wants to try.
  it("has every case that the page is there to show", () => {
    expect(LINES.length).toBeGreaterThanOrEqual(16);
    expect(new Set(LINES.map((l) => l.who)).size).toBe(3);
    const sentences = (l) => l.text.match(/[.!?]/g).length;
    const words = (l) => l.text.split(" ").length;
    expect(LINES.some((l) => l.who === "jester" && sentences(l) === 3)).toBe(true);
    expect(LINES.filter((l) => words(l) <= 3).length).toBeGreaterThanOrEqual(2);
    expect(LINES.some((l) => l.script !== l.text)).toBe(true);
    expect(LINES.some((l, i) => l.who !== "jester" && LINES[i + 1] && LINES[i + 1].who !== "jester")).toBe(true);
  });

  // Why this test matters: cutting in has to be possible more than once in the
  // play, or nobody finds it.
  it("lets the person cut in at several places", () => {
    const voiceS = Object.fromEntries(LINES.filter((l) => l.voice !== undefined).map((l) => [l.index, 4]));
    const run = { ...createRun({ lines: LINES, who: "jester", voiceS }), phase: "line" };
    const places = LINES.filter((l) => canCut({ ...run, at: l.index }));
    expect(places.length).toBeGreaterThanOrEqual(3);
    expect(places.every((l) => roleOf(run, l) === "voiced")).toBe(true);
  });
});

describe("a line in pieces", () => {
  // Why this test matters: the words fill by their number. One piece more or
  // less than the clock knows, and every word behind it fills at a wrong time.
  it("has as many timed pieces as the clock has words", () => {
    for (const { script, text } of LINES) {
      expect(piecesOf(script).filter((p) => p.isTimed)).toHaveLength(wordsOf(text).length);
    }
  });

  // Why this test matters: a note that is spoken aloud spoils a take.
  it("tells notes from words", () => {
    expect(piecesOf("(bows to both) A king (pause) sits.").map((p) => [p.text, p.isNote, p.isTimed])).toEqual([
      ["(bows to both)", true, false],
      ["A", false, true],
      ["king", false, true],
      ["(pause)", true, true],
      ["sits.", false, true],
    ]);
  });
});
