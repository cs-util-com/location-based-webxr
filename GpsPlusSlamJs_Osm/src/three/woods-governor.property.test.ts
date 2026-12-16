import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { createWoodsGovernor, WOODS_GOVERNOR } from "./woods-governor.js";

/**
 * Whatever the frames, the ladder's length and its first judged rung, the governor's rung stays on
 * its ladder (never past the last, so never no woods), moves one rung at a
 * time except for the worthwhile test's return to full, and is a function
 * of its input alone: the same frames give the same rungs, which is what
 * makes a phone reading reproducible here.
 */
const frames = fc.array(
  fc.record({
    ms: fc.double({ min: 1, max: 4000, noNaN: true }),
    chained: fc.boolean(),
  }),
  { maxLength: 400 },
);

const ladders = fc.record({
  rungs: fc.integer({ min: 1, max: 6 }),
  judgeRung: fc.integer({ min: 1, max: 6 }),
});

function rungs(
  input: readonly { ms: number; chained: boolean }[],
  auto = true,
  ladder: { rungs?: number; judgeRung?: number } = {},
): number[] {
  const governor = createWoodsGovernor({ auto, ...ladder });
  const out: number[] = [];
  let at = 0;
  for (const { ms, chained } of input) {
    at += ms;
    governor.frame(at, chained);
    out.push(governor.state().rung);
  }
  return out;
}

describe("woods governor properties", () => {
  it("keeps the rung on the ladder and moves it one rung at a time, or back to full", () => {
    fc.assert(
      fc.property(frames, ladders, (input, ladder) => {
        let before = 0;
        for (const rung of rungs(input, true, ladder)) {
          expect(Number.isInteger(rung)).toBe(true);
          expect(rung).toBeGreaterThanOrEqual(0);
          expect(rung).toBeLessThan(ladder.rungs);
          const step = rung - before;
          expect(step === 0 || Math.abs(step) === 1 || rung === 0).toBe(true);
          before = rung;
        }
      }),
    );
  });

  it("is deterministic", () => {
    fc.assert(
      fc.property(frames, ladders, (input, ladder) => {
        expect(rungs(input, true, ladder)).toEqual(rungs(input, true, ladder));
      }),
    );
  });

  // WHY: slow frames may come from anything, a new place loading or a busy
  // phone, in any number and at any rung. Whatever came before, a device that
  // is fast from now on has its full woods back once the longest rest is
  // over, and one whose woods are its cost is thinned by then: no verdict is
  // final.
  it("locks no device at a wrong rung, whatever slow frames came before", () => {
    const spells = fc.array(
      fc.record({
        ms: fc.double({ min: 10, max: 240, noNaN: true }),
        seconds: fc.integer({ min: 1, max: 30 }),
        idleS: fc.integer({ min: 0, max: 900 }),
      }),
      { maxLength: 20 },
    );
    fc.assert(
      fc.property(spells, ladders, (input, ladder) => {
        for (const [full, thinned] of [
          [20, 20],
          [60, 40],
        ] as const) {
          const governor = createWoodsGovernor(ladder);
          let at = 0;
          const run = (seconds: number, ms: (rung: number) => number) => {
            governor.frame((at += 1), false);
            for (const end = at + seconds * 1000; at < end;) {
              governor.frame((at += ms(governor.state().rung)), true);
            }
          };
          for (const { ms, seconds, idleS } of input) {
            run(seconds, () => ms);
            at += idleS * 1000;
          }
          const device = (rung: number) => (rung === 0 ? full : thinned);
          // Still mostly fed, so a rest that began in the last spell ends.
          run(WOODS_GOVERNOR.restMaxS + 120, device);
          const { rung } = governor.state();
          expect(rung > 0).toBe(full > 50 && ladder.rungs > 1);
        }
      }),
      { numRuns: 60 },
    );
  });

  it("never moves with auto off", () => {
    fc.assert(
      fc.property(frames, ladders, (input, ladder) => {
        expect(rungs(input, false, ladder).every((rung) => rung === 0)).toBe(
          true,
        );
      }),
    );
  });

  // The session's seed as a property: its average is the first counted
  // frame, then the smaller of the first two, then the median of the first
  // three, whatever they are (none over `gapMs`, so each is counted), and no
  // verdict can be reached before the seed exists. The fourth is smoothed
  // into it, entering at most `spikeLimit` times the seed.
  it("seeds the session's average at the median of its first three counted frames", () => {
    // Whole milliseconds, so the clock sums them exactly.
    const counted = fc.integer({ min: 1, max: WOODS_GOVERNOR.gapMs });
    fc.assert(
      fc.property(fc.tuple(counted, counted, counted, counted), (four) => {
        const three = four.slice(0, 3);
        const governor = createWoodsGovernor();
        let at = 0;
        governor.frame(at, true);
        const seen: number[] = [];
        for (const ms of three) {
          at += ms;
          governor.frame(at, true);
          seen.push(ms);
          const sorted = [...seen].sort((a, b) => a - b);
          expect(governor.state().averageMs).toBe(
            sorted[(sorted.length - 1) >> 1],
          );
          expect(governor.state().rung).toBe(0);
        }
        const seeded = governor.state().averageMs ?? Number.NaN;
        const fourth = four[3];
        governor.frame(at + fourth, true);
        const G = WOODS_GOVERNOR;
        expect(governor.state().averageMs).toBeCloseTo(
          seeded +
            (Math.min(fourth, G.spikeLimit * seeded) - seeded) * G.smoothing,
          9,
        );
      }),
    );
  });

  // The idle-gap guard as a property: a frame stream with no chained frame
  // is all idle, so it can never thin the woods.
  it("never steps on unchained frames alone", () => {
    fc.assert(
      fc.property(frames, (input) => {
        const idle = input.map((frame) => ({ ...frame, chained: false }));
        expect(rungs(idle).every((rung) => rung === 0)).toBe(true);
      }),
    );
  });
});
