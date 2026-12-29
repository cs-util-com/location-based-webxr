import fc from "fast-check";
import { expect, it } from "vitest";

import { nextTimeLeft, NO_TIME } from "./time-left.js";

// Why this test matters: whatever the readings are, also after the end or with
// a clock that stood still, "0 min" or "-3 min" would be nonsense on the page.
it("never shows less than a minute, nor a part of one", () => {
  const reading = fc.record({
    ms: fc.integer({ min: 0, max: 60_000 }),
    done: fc.double({ min: -0.1, max: 0.3, noNaN: true }),
  });
  fc.assert(
    fc.property(fc.array(reading, { maxLength: 60 }), (steps) => {
      let left = NO_TIME;
      let [ms, done] = [0, 0];
      for (const step of steps) {
        [ms, done] = [ms + step.ms, done + step.done];
        left = nextTimeLeft(left, { ms, done });
        if (left.minutes === null) continue;
        expect(Number.isInteger(left.minutes)).toBe(true);
        expect(left.minutes).toBeGreaterThanOrEqual(1);
      }
    }),
  );
});

// Why this test matters: at a steady speed the number is a countdown: down by
// one a minute, never up, and true to within a minute.
it("counts down steadily at a steady speed", () => {
  fc.assert(
    fc.property(
      fc.integer({ min: 60, max: 7200 }),
      fc.integer({ min: 1000, max: 9000 }),
      (wholeS, everyMs) => {
        let left = NO_TIME;
        let before: number | null = null;
        for (let ms = 0; ms <= wholeS * 1000; ms += everyMs) {
          left = nextTimeLeft(left, { ms, done: ms / (wholeS * 1000) });
          const { minutes } = left;
          if (minutes === null) continue;
          const exact = wholeS / 60 - ms / 60_000;
          expect(minutes).toBeGreaterThan(exact - 1e-6);
          expect(minutes).toBeLessThanOrEqual(Math.max(1, exact + 1 + 1e-6));
          expect([0, 1]).toContain((before ?? minutes) - minutes);
          before = minutes;
        }
      },
    ),
    // 60 took most of the 5 s a test may take on a busy machine.
    { numRuns: 25 },
  );
});
