import fc from "fast-check";
import { expect, it } from "vitest";

import { type ArSample, measurePart } from "./ar-numbers.js";

const pose = fc.option(
  fc.record({
    x: fc.double({ min: -50, max: 50, noNaN: true }),
    y: fc.double({ min: -2, max: 2, noNaN: true }),
    z: fc.double({ min: -50, max: 50, noNaN: true }),
    emulatedPosition: fc.boolean(),
  }),
);
/** As the page collects them: in the order of time. */
const samples = fc
  .array(
    fc.record(
      {
        ms: fc.double({ min: 0, max: 90_000, noNaN: true }),
        pose,
        steps: fc.nat(100),
        reset: fc.boolean(),
      },
      { requiredKeys: ["ms"] },
    ),
  )
  .map((all): ArSample[] => all.sort((a, b) => a.ms - b.ms));
const length = fc.double({ min: 0, max: 90_000, noNaN: true });

// Why this test matters: the numbers decide whether training may run beside
// AR, and a session ended at any moment must still give numbers that agree.
it("gives numbers that agree with each other for any part", () => {
  fc.assert(
    fc.property(samples, length, (all, ms) => {
      const r = measurePart(all, ms);
      expect(r.losses).toBeLessThanOrEqual(r.untracked);
      expect(r.untracked).toBeLessThanOrEqual(r.pictures);
      expect(r.medianMs === null).toBe(r.pictures < 2);
      const gaps = [r.medianMs, r.p95Ms, r.longestMs].map(Number);
      expect(gaps).toEqual([...gaps].sort((a, b) => a - b));
      for (const rate of [r.fps, r.stepsPerS]) {
        expect(Number.isFinite(rate) && rate >= 0).toBe(true);
      }
    }),
  );
});

// Why this test matters: the change of load itself must not be measured.
it("never counts the first five seconds", () => {
  fc.assert(
    fc.property(samples, length, (all, ms) => {
      const later = all.filter((s) => s.ms >= 5000);
      expect(measurePart(all, ms)).toEqual(measurePart(later, ms));
    }),
  );
});
