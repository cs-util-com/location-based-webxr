import { expect, it } from "vitest";

import { phoneValuesFrom } from "../splat-trainer/trainer-choice.js";
import { longerPlan, plannedSteps, RUN_STEPS } from "./run-plan.js";

// Why this test matters: the default of a phone's values is a much shorter run. If
// it came through, the page would end early with every step size falling too fast.
it("plans the whole run unless the address asks for a number it takes", () => {
  const steps = (search: string): number =>
    plannedSteps(search, phoneValuesFrom(search)?.steps);
  for (const search of [
    ...["", "?trainer=phone", "?steps=1000", "?trainer=phone&steps=0"],
    ...["?trainer=phone&steps=7", "?trainer=phone&steps=many"],
  ]) {
    expect(steps(search)).toBe(RUN_STEPS);
  }
  expect(steps("?trainer=phone&steps=1000")).toBe(1000);
  expect(steps("?trainer=phone&steps=3000")).toBe(3000);
});

// Why this test matters: a longer plan that is not longer than the steps a run
// already made would offer minutes for nothing.
it("leaves every plan steps to go on with", () => {
  expect(longerPlan(RUN_STEPS)).toBe(30_000);
  expect(longerPlan(1000)).toBe(2000);
});
