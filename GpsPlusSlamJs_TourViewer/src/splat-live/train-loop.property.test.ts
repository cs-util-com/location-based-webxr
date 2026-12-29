import fc from "fast-check";
import { expect, it } from "vitest";

import { renewSpacing, Stillness } from "./train-loop.js";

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

// Why this test matters: a finger lifted from the view must not end a Pause,
// nor "Continue" train under a finger or in the idle part of the AR
// measurement. Whoever waits must also be let go once nothing holds any more.
it("rests exactly while one of its reasons holds", async () => {
  const change = fc.oneof(
    fc.record({ why: fc.constant("move"), on: fc.boolean() }),
    fc.record({ why: fc.constant("pause"), on: fc.boolean() }),
    fc.record({ why: fc.constant("pace"), on: fc.boolean() }),
  );
  await fc.assert(
    fc.asyncProperty(fc.array(change, { maxLength: 30 }), async (changes) => {
      const stillness = new Stillness();
      const holds = { move: false, pause: false, pace: false };
      let waits = false;
      for (const { why, on } of changes) {
        holds[why] = on;
        if (why === "pace") stillness.pace(on ? 0 : 0.5);
        else if (why === "pause") stillness.pause(on);
        else stillness.move(on);
        const any = holds.move || holds.pause || holds.pace;
        expect(stillness.resting).toBe(any);
        expect(stillness.stopped).toBe(holds.pause || holds.pace);
        await Promise.resolve();
        expect(waits).toBe(waits && any);
        if (any && !waits) {
          waits = true;
          void stillness.still().then(() => (waits = false));
        }
      }
    }),
  );
});
