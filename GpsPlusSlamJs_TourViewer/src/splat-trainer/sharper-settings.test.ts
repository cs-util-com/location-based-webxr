/**
 * Why these tests matter: a sharper version is only worth its wait when it
 * trains more steps than the first, and a time limit left at the first one's
 * would cut every sharper one off on a slow phone.
 */
import { describe, expect, it } from "vitest";

import { plan } from "../test-support/splat-trainer-fixtures.js";
import {
  runSettings,
  sharperSettings,
  stepGainOf,
  type VersionSettings,
} from "./sharper-settings.js";
import {
  PHONE_VALUES,
  phoneSettings,
  TRAINER_DEFAULTS,
} from "./trainer-defaults.js";
import { iterationBudget } from "./training-budget.js";
import type { PlannedWindow } from "./window-plan.js";

/** A stretch with `photos` to train on. */
function stretch(photos: number): PlannedWindow {
  const w = plan(1)[0];
  if (w === undefined) throw new Error("no stretch");
  const train = Array.from({ length: photos }, (_, i) => i);
  return { ...w, window: { ...w.window, train } };
}

const computer: VersionSettings = {
  first: TRAINER_DEFAULTS,
  sharper: sharperSettings("computer", TRAINER_DEFAULTS),
};
const phoneWith = (steps: number): VersionSettings => {
  const first = phoneSettings({ ...PHONE_VALUES, steps });
  return { first, sharper: sharperSettings("phone", first) };
};

describe("the steps", () => {
  it("are 8000 on a phone, whatever the number of photos", () => {
    for (const n of [20, 100, 300])
      expect(iterationBudget(n, phoneWith(3000).sharper)).toBe(8000);
  });

  it("are 150 per photo on a computer, and at least 8000", () => {
    expect(
      [20, 53, 54, 100, 1000].map((n) => iterationBudget(n, computer.sharper)),
    ).toEqual([8000, 8000, 8100, 15_000, 30_000]);
  });

  it("are counted against the first version's of the same stretch", () => {
    expect(stepGainOf(stretch(100), phoneWith(3000))).toBeCloseTo(8000 / 3000);
    expect(stepGainOf(stretch(100), computer)).toBe(5);
    // An address that asks for more leaves nothing to be had.
    expect(stepGainOf(stretch(100), phoneWith(8000))).toBe(1);
    expect(stepGainOf(stretch(100), phoneWith(30_000))).toBeLessThan(1);
  });
});

describe("the time limit", () => {
  it("is the first version's, a second for each two and a half steps, for a sharper one", () => {
    const limit = (v: VersionSettings, photos: number) =>
      runSettings({ window: stretch(photos), version: "sharper" }, v).deadlineS;
    expect(limit(computer, 20)).toBe(3200);
    expect(limit(computer, 100)).toBe(6000);
    expect(limit(phoneWith(3000), 100)).toBe(3200);
    // A first version of few steps does not stretch it.
    expect(limit(phoneWith(500), 100)).toBe(3200);
  });

  // Why: a phone whose first version ran out of time is offered a sharper
  // one by its own slow steps; under the usual limit that one is cut off too,
  // after most of an hour, and gives nothing.
  it("grows with what the first version took on a slow device", () => {
    const limit = (expectedS: number | null) =>
      runSettings(
        { window: stretch(100), version: "sharper", expectedS },
        phoneWith(3000),
      ).deadlineS;
    expect(limit(4800)).toBe(9600);
    expect(limit(1000)).toBe(3200);
    expect(limit(null)).toBe(3200);
  });

  it("leaves a first version's settings alone", () => {
    expect(
      runSettings({ window: stretch(100), version: "first" }, computer),
    ).toBe(TRAINER_DEFAULTS);
  });

  // Why: a stuck preparation is as stuck in a sharper run.
  it("leaves the preparation's limit alone", () => {
    const of = (version: "first" | "sharper") =>
      runSettings({ window: stretch(100), version }, computer).prepareCapS;
    expect(of("sharper")).toBe(of("first"));
  });
});
