import fc from "fast-check";
import { expect, it } from "vitest";

import { renewSpacing } from "./round-loop.js";

// Whole hundredths: `fc.double` gives mostly numbers next to 0.
const hundredths = (most: number) =>
  fc.integer({ min: 0, max: most * 100 }).map((n) => n / 100);
const took = hundredths(600);
const rate = fc.option(hundredths(500));

// Why this test matters: too close and a slow phone spends its time on showing
// instead of training; a spacing that is no whole number of steps, or endless,
// would end the renewals.
it("keeps the renewals to a quarter of the time, 500 steps apart at least", () => {
  fc.assert(
    fc.property(took, rate, (tookS, stepsPerS) => {
      const steps = renewSpacing(tookS, stepsPerS);
      expect(Number.isInteger(steps)).toBe(true);
      expect(steps).toBeGreaterThanOrEqual(500);
      // The renewal's time in steps, over that of the training until the next.
      const cost = tookS * (stepsPerS ?? 0);
      expect(cost).toBeLessThanOrEqual(0.25 * steps * (1 + 1e-9));
      // And no further apart than that needs.
      expect(steps).toBeLessThanOrEqual(Math.max(500, 4 * cost + 1));
    }),
  );
});

// Why this test matters: a renewal that takes longer must never come sooner.
it("moves the renewals apart as they take longer", () => {
  fc.assert(
    fc.property(took, took, rate, (a, b, stepsPerS) => {
      expect(renewSpacing(Math.min(a, b), stepsPerS)).toBeLessThanOrEqual(
        renewSpacing(Math.max(a, b), stepsPerS),
      );
    }),
  );
});
