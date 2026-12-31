import { expect, it } from "vitest";

import { phoneValuesFrom } from "../splat-trainer/trainer-choice.js";
import { longerPlan, plannedSteps, RUN_STEPS, sharpenMs } from "./run-plan.js";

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

// Why this test matters: the person decides by these minutes. At 53.9 steps a
// second, as one phone had it, the longer half takes about nine; a run that was
// ended early has more to go, and one at its end nothing.
it("says how long the longer run takes from where the splat is", () => {
  const minutes = (at: number) =>
    sharpenMs(RUN_STEPS, at, 1000 / 53.9) / 60_000;
  expect(minutes(15_000)).toBeCloseTo(8.8, 1);
  expect(minutes(5000)).toBeCloseTo(14.7, 1);
  expect(minutes(30_000)).toBe(0);
  expect(minutes(30_500)).toBe(0);
  // The picture is renewed as often as before: 15,000 steps at 4 ms more.
  expect(sharpenMs(RUN_STEPS, 15_000, 20, 4)).toBeCloseTo(
    sharpenMs(RUN_STEPS, 15_000, 20) + 60_000,
  );
});
