/**
 * Where the others stand while the text is acted. A figure that jumps, or that
 * moves its mouth in somebody else's line, takes the person out of the play.
 */

import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { runOf } from "../test-support/script-walks";
import type { SpokenLine } from "./play-script";
import { cueOf } from "./script-stage";
import { lengthOf, reduce, roleOf, type ScriptRun } from "./script-turns";
import { voicesOf, type TakeOfLines } from "./script-voices";

const said = (lineId: string, fromS: number): SpokenLine => ({
  ...{ lineId, fromS, toS: fromS + 2, words: "Hm.", by: "tap" },
});
const v: TakeOfLines = {
  ...{ takeId: "v", actorId: "v", startS: 10, lengthS: 20 },
  lines: [said("1", 3), said("3", 9)],
};
const cue = (run: ScriptRun, now: number, take = v) =>
  cueOf(run, voicesOf([v]), { actorId: take.actorId, takes: [take] }, now);
/** "o" says the first line until second 8, then the other one speaks. */
const START = runOf("ovov");
const ANSWERED = reduce(START, { type: "said", now: 8 });

describe("a figure while the text is acted", () => {
  // Why this test matters: this is what makes the others play along at all.
  it("goes to its line, waits there, and speaks it when it comes", () => {
    expect(cue(START, 1)).toMatchObject({ sceneS: 11, isStill: false });
    expect(cue(START, 5)).toMatchObject({ sceneS: 13, isStill: true });
    expect(cue(ANSWERED, 8.35)).toMatchObject({ sceneS: 13, isSpeaking: true });
    expect(cue(ANSWERED, 9.35)).toMatchObject({ sceneS: 14, isSpeaking: true });
    const over = reduce(ANSWERED, { type: "tick", now: 11 });
    expect(cue(over, 11.35)).toMatchObject({ sceneS: 16, isSpeaking: false });
    expect(cue(over, 60)).toMatchObject({ sceneS: 19, isStill: true });
  });

  // Why this test matters: an answer that comes sooner than on the recording
  // leaves no time for the way. A jump would show that.
  it("hurries in the breath before a line that comes early", () => {
    const early = reduce(START, { type: "said", now: 1 });
    const at = [1, 1.175, 1.349].map((now) => cue(early, now)!.sceneS);
    expect(at[0]).toBeCloseTo(11, 6);
    expect(at[1]).toBeCloseTo(12, 6);
    expect(at[2]).toBeCloseTo(13, 1);
  });

  // Why this test matters: it is still the partner somebody walks up to.
  it("stands at its beginning when none of its lines are recorded", () => {
    const w = { ...v, takeId: "w", actorId: "w", startS: 4 };
    const { lines: _none, ...improvised } = w;
    expect(cue(ANSWERED, 9, improvised)).toEqual({
      ...{ sceneS: 4, isSpeaking: false, isStill: true },
    });
    const nobody = { actorId: "w", takes: [] };
    expect(cueOf(START, voicesOf([v]), nobody, 1)).toBeNull();
  });

  // Why this test matters: with every frame the figure is where this says. No
  // order of taps may let it leap on the stage, but for going back in the text.
  it("never jumps while the text goes on", () => {
    const FRAME_S = 1 / 20;
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 0, max: 80 }), {
          ...{ minLength: 4, maxLength: 8 },
        }),
        fc.boolean(),
        (waits, isCut) => {
          let run = runOf("ovov");
          let now = 0;
          let before = cue(run, 0)!.sceneS;
          const ways: number[] = [0];
          for (const wait of waits) {
            const untilS = now + wait / 10;
            while (now < untilS) {
              now += FRAME_S;
              run = reduce(run, { type: "tick", now });
              const { sceneS } = cue(run, now)!;
              ways.push(sceneS - before);
              before = sceneS;
            }
            if (run.phase !== "line") break;
            const isOwn = roleOf(run, run.at) === "own";
            const isLong = now - run.beganS! >= 0.3;
            if (isOwn && isLong) run = reduce(run, { type: "said", now });
            else if (isCut) run = reduce(run, { type: "cut", now });
            expect(lengthOf(run, 1)).toBe(2);
          }
          expect(Math.min(...ways)).toBeGreaterThanOrEqual(-1e-6);
          // All of the way in a breath is the fastest it can be.
          expect(Math.max(...ways)).toBeLessThan((6 / 0.35) * FRAME_S + 0.01);
        },
      ),
    );
  });
});
