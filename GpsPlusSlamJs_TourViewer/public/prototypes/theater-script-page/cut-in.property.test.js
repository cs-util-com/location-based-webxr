import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { sceneOf } from "../theater-record-with-text/scene.js";
import { createRun, ownKept, reduce, roleOf } from "../theater-record-with-text/turns.js";
import { LINES } from "./play.js";

const voiceS = Object.fromEntries(LINES.filter((l) => l.voice !== undefined).map((l) => [l.index, 3 + (l.index % 3)]));
const step = fc.record({
  type: fc.constantFrom("tick", "tick", "said", "said", "cut", "again", "back", "pause", "resume"),
  // Whole tenths: any double would nearly always be next to nothing.
  afterS: fc.integer({ min: 0, max: 60 }).map((tenths) => tenths / 10),
  hasSpoken: fc.boolean(),
  index: fc.nat({ max: LINES.length }),
});

describe("any way through the play with cutting in and going back", () => {
  // Why this test matters: cuts, taps on earlier lines, repeats and stops meet
  // in any order. No own line may be lost or end by itself, a cut may only ever
  // lie over a recorded voice, and the scene must have each voice begin when it
  // did in the take.
  it("loses no line, cuts only into a voice, and fits the scene", () => {
    let waysWithCuts = 0;
    fc.assert(
      fc.property(fc.array(step, { maxLength: 80, size: "max" }), (steps) => {
        let now = 1;
        let hasCut = false;
        let run = reduce(createRun({ lines: LINES, who: "jester", voiceS }), { type: "start", now });
        for (const { type, afterS, hasSpoken, index } of steps) {
          now += afterS;
          const before = run;
          const isOwn = run.phase === "line" && roleOf(run, LINES[run.at]) === "own";
          const voice = hasSpoken && isOwn ? { fromS: run.beganS, toS: now } : null;
          run = reduce(run, { type, now, hasSpoken, voice, index });
          expect(type === "tick" && isOwn && run !== before).toBe(false);
          const kept = new Set(ownKept(run).map((e) => e.index));
          for (const e of ownKept(before)) expect(kept.has(e.index)).toBe(true);
          expect(run.said.map((e) => e.index)).toEqual(run.said.map((_, i) => i));
          for (const e of run.said.filter((one) => one.cutS !== undefined)) {
            hasCut = true;
            const under = run.said[e.index - 1];
            expect(under.role).toBe("voiced");
            expect(e.beganS).toBeGreaterThan(under.beganS);
            expect(e.beganS).toBeLessThan(under.endS);
          }
          if (run.phase !== "line" || run.cutS !== null) continue;
          // The line at hand begins behind every recorded voice.
          if (roleOf(run, LINES[run.at]) === "own") continue;
          const { blocks, turnsS } = sceneOf(run);
          for (const b of blocks.filter((one) => one.role === "voiced" && one.index < run.at))
            expect(turnsS[run.at]).toBeGreaterThan(b.atS + b.lengthS);
        }
        if (hasCut) waysWithCuts += 1;
      }),
      { numRuns: 300 },
    );
    // The property says something only if there were any. About 24 of 300 ways
    // have a cut; how many exactly depends on the seed, so no number is asked.
    expect(waysWithCuts).toBeGreaterThan(0);
  });
});
