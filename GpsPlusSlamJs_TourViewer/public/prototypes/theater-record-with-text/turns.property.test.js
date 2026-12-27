import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { LINES } from "./play.js";
import { createRun, ownKept, reduce, roleOf } from "./turns.js";

const voiceS = { 1: 4, 4: 5, 7: 3, 9: 3.5, 12: 4 };
const step = fc.record({
  type: fc.constantFrom("tick", "said", "said", "again", "pause", "resume"),
  afterS: fc.double({ min: 0, max: 9, noNaN: true }),
  hasSpoken: fc.boolean(),
});

describe("any way through the play", () => {
  // Why this test matters: ticks, taps, repeats and stops meet in any order on
  // a phone. A line once said must stay reachable, an own line must end by
  // nothing but a tap, and the times must stay in order.
  it("never loses a said line, never ends an own one by itself", () => {
    fc.assert(
      fc.property(fc.array(step, { maxLength: 80, size: "max" }), (steps) => {
        let now = 1;
        let run = reduce(createRun({ lines: LINES, who: "jester", voiceS }), { type: "start", now });
        for (const { type, afterS, hasSpoken } of steps) {
          now += afterS;
          const before = run;
          const isOwn = run.phase === "line" && roleOf(run, LINES[run.at]) === "own";
          const voice = hasSpoken && run.beganS !== null ? { fromS: run.beganS, toS: now } : null;
          run = reduce(run, { type, now, hasSpoken, voice });
          expect(type === "tick" && isOwn && run !== before).toBe(false);
          const kept = new Set(ownKept(run).map((e) => e.index));
          for (const e of ownKept(before)) expect(kept.has(e.index)).toBe(true);
          expect(run.said.map((e) => e.index)).toEqual(run.said.map((_, i) => i));
          for (const e of run.said) expect(e.endS).toBeGreaterThanOrEqual(e.beganS);
        }
        const kept = ownKept(run).map((e) => e.index);
        const ended = reduce(run, { type: "end" });
        expect(ended.said.filter((e) => e.role === "own").map((e) => e.index)).toEqual(kept);
      }),
      { numRuns: 300 },
    );
  });
});
