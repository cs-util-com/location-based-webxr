import { expect, it } from "vitest";

import { trainerChoiceFrom } from "../splat-trainer/trainer-choice.js";
import { plannedSteps, RUN_STEPS } from "./run-plan.js";

// Why this test matters: the trainer page's default is a much shorter run. If
// it came through, the page would end early with every step size falling too fast.
it("plans the whole run unless the address asks for a number it takes", () => {
  const steps = (search: string): number =>
    plannedSteps(search, trainerChoiceFrom(search).phone?.steps);
  for (const search of [
    ...["", "?trainer=phone", "?steps=1000", "?trainer=phone&steps=0"],
    ...["?trainer=phone&steps=7", "?trainer=phone&steps=many"],
  ]) {
    expect(steps(search)).toBe(RUN_STEPS);
  }
  expect(steps("?trainer=phone&steps=1000")).toBe(1000);
  expect(steps("?trainer=phone&steps=3000")).toBe(3000);
});
