/**
 * The person looks at the stage and has one glance for this. A place that
 * promises something else than its tap does costs them the line.
 */

import { describe, expect, it } from "vitest";
import { runOf } from "../test-support/script-walks";
import { hudOf, litOf } from "./script-hud";
import { secondsOf } from "./script-pace";
import { reduce, type ScriptRun } from "./script-turns";

const NAMES: Record<string, string> = { o: "Ada", v: "King", s: "" };
const hud = (run: ScriptRun, now: number) =>
  hudOf(run, now, (actorId) => NAMES[actorId] ?? "");
const at = (lines: string, ...taps: [ScriptActionType, number][]) =>
  taps.reduce((run, [type, now]) => reduce(run, { type, now }), runOf(lines));
type ScriptActionType = "said" | "cut" | "tick";

describe("the place under the thumb", () => {
  // Why this test matters: the person decides alone when their line is over.
  it("ends an own line", () => {
    expect(hud(at("ov"), 1).thumb).toMatchObject({ is: "said", words: "Done" });
    expect(hud(at("ov"), 1).spoken).toMatch(/^Your line: /);
  });

  // Why this test matters: it is offered exactly while the tap does it.
  it("cuts in while a voice speaks that the own line follows", () => {
    const run = at("ovo", ["said", 2]);
    expect(hud(run, 2.1).thumb).toEqual({
      ...{ is: "cut", words: "Cut in", hint: "The King speaks on" },
    });
    const cut = reduce(run, { type: "cut", now: 3 });
    expect(hud(cut, 3.1).thumb).toEqual({
      ...{ is: "said", words: "Done", hint: "The King speaks on" },
    });
    expect(hud(cut, 9).thumb.hint).toBe("Tap when you have said it");
  });

  // Why this test matters: nobody may be cut off who comes between.
  it("waits while the own line is not the next one", () => {
    const run = at("ovvo", ["said", 2]);
    expect(hud(run, 2.1).thumb).toMatchObject({
      ...{ is: "wait", words: "Listen to the King" },
    });
  });

  // Why this test matters: a line that nobody recorded has no voice to cut
  // into, and its end cannot be heard. The words are the only sign.
  it("tells of the own turn before it comes", () => {
    const run = at("oso", ["said", 2]);
    expect(hud(run, 2.1).thumb.is).toBe("wait");
    const [, line] = run.lines;
    const endS = run.beganS! + Math.max(1, secondsOf(line!.text));
    expect(hud(run, endS - 0.5).thumb.words).toBe("You are next");
  });

  // Why this test matters: who has nothing more to say must not wait for a
  // turn that never comes.
  it("says that the last own line is over", () => {
    expect(hud(at("ov", ["said", 2]), 2.1).thumb).toMatchObject({
      ...{ is: "wait", words: "That was your last line" },
    });
  });

  // Why this test matters: before the first own line there is nothing to say
  // again, and a button without an effect looks broken.
  it("offers to say it again only when that changes something", () => {
    expect(hud(at("vo"), 1).canSayAgain).toBe(false);
    expect(hud(at("ov"), 1).canSayAgain).toBe(true);
    expect(hud(at("ov", ["said", 2]), 2.1).canSayAgain).toBe(true);
  });
});

describe("the words that light up", () => {
  // Why this test matters: they show where the other one is in the line, also
  // when the recorded voice is slower than the estimate.
  it("follow the length of the voice, and stay dark in an own line", () => {
    const run = at("ov", ["said", 2]);
    const words = run.lines[1]!.text.split(" ").length;
    const beganS = run.beganS!;
    const { voiceS, lines } = run;
    const lastS = beganS + voiceS[lines[1]!.id]!;
    expect(litOf(run, beganS)).toBe(0);
    expect(litOf(run, beganS + 0.01)).toBe(1);
    expect(litOf(run, lastS)).toBe(words);
    expect(litOf(at("ov"), 1)).toBe(0);
  });
});
