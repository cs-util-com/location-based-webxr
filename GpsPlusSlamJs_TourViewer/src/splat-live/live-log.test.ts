import { describe, expect, it } from "vitest";

import { bothScores, createRunNumbers, percentile } from "./live-log.js";
import type { RunResult } from "./live-trainer.js";

const result: RunResult = {
  ...{ step: 3000, splats: 1234, heldOutDb: 21.456, atCameraDb: 25 },
  photosUsed: 20,
  speed: { steps: 300, s: 10, restedS: 65 },
};

describe("the run's line in the log", () => {
  // Why this test matters: the log is all that comes back from a phone; a
  // number under the wrong name leads to the wrong fix.
  it("names the scores, the speed, the gaps and the renewals", () => {
    const numbers = createRunNumbers();
    for (let i = 1; i <= 20; i++) numbers.gap(i * 10);
    numbers.renewed(500, 812.4);
    numbers.renewed(1000, 90);
    const line = numbers.line(result);
    expect(line).toContain("the run ended at step 3000, 1234 splats");
    expect(line).toContain("held out 21.46 dB, trained on 25.00 dB");
    expect(line).toContain("steps a second 30.0 over 10 s, rested 65 s");
    expect(line).toContain("middle 100 ms, 95th of a hundred 190 ms, of 20");
    expect(line).toContain("500: 812 ms, 1000: 90 ms");
  });

  // Why this test matters: "0 ms" for what nobody measured would look like a
  // number to rest a decision on.
  it("says what was not measured", () => {
    const line = createRunNumbers().line({ ...result, heldOutDb: null });
    expect(line).toContain("held out not measured");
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

// Why this test matters: nothing on the page judges between the two splats, so
// the log is where their scores can be compared, each under its own name.
it("has the scores of the first and the sharper splat side by side", () => {
  const sharper = { ...result, step: 6000, heldOutDb: 22.9 };
  expect(
    bothScores({ step: 3000, result }, { step: 6000, result: sharper }),
  ).toBe(
    "first splat: step 3000, held out 21.46 dB, trained on 25.00 dB; sharper one: step 6000, held out 22.90 dB, trained on 25.00 dB",
  );
  // One that stopped on its way has no score.
  expect(
    bothScores({ step: 3000, result }, { step: 4000, result: null }),
  ).toMatch(/step 4000, held out not measured, trained on not measured$/);
});
