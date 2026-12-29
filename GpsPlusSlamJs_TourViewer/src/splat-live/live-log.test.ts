import { describe, expect, it } from "vitest";

import { createRoundNumbers, percentile } from "./live-log.js";
import type { RoundResult } from "./live-trainer.js";

const result: RoundResult = {
  ...{ round: 1, step: 3000, splats: 1234, heldOutDb: 21.456, atCameraDb: 25 },
  photosUsed: 20,
  speed: { rest: { steps: 300, s: 10 }, moving: { steps: 0, s: 0 } },
};

describe("a round's line in the log", () => {
  // Why this test matters: the log is all that comes back from a phone; a
  // number under the wrong name leads to the wrong fix.
  it("names the scores, the speed, the gaps and the renewals", () => {
    const numbers = createRoundNumbers();
    for (let i = 1; i <= 20; i++) numbers.gap(i * 10);
    numbers.renewed(500, 812.4);
    numbers.renewed(1000, 90);
    const line = numbers.line(result, true);
    expect(line).toContain("round 1 ended at step 3000, 1234 splats");
    expect(line).toContain("held out 21.46 dB, trained on 25.00 dB, kept");
    expect(line).toContain("at rest 30.0 over 10 s, while moving - over 0 s");
    expect(line).toContain("middle 100 ms, 95th of a hundred 190 ms, of 20");
    expect(line).toContain("500: 812 ms, 1000: 90 ms");
  });

  // Why this test matters: numbers carried over would blame a round for what
  // the one before it did.
  it("starts each round empty, and says what was not measured", () => {
    const numbers = createRoundNumbers();
    numbers.gap(400);
    numbers.renewed(500, 800);
    numbers.line(result, true);
    const line = numbers.line({ ...result, heldOutDb: null }, false);
    expect(line).toContain("held out not measured");
    expect(line).toContain("worse, the one before is kept");
    expect(line).toContain("middle -, 95th of a hundred -, of 0");
    expect(line).toContain("(step: time until shown) none");
  });
});

// Why this test matters: a view that never moved has no gaps, and "NaN ms" in
// the log would look like a fault.
it("has no percentile of nothing", () => {
  expect(percentile([], 0.5)).toBeNull();
  expect(percentile([30, 10, 20], 0.5)).toBe(20);
});
