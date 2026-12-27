import { describe, expect, it } from "vitest";

import {
  PHONE_VALUES,
  phoneSettings,
  TRAINER_DEFAULTS,
} from "./trainer-defaults.js";
import { iterationBudget } from "./training-budget.js";

/**
 * Why these tests matter: a phone's result is compared with a computer's,
 * so the phone settings may differ in the named values only, and the
 * computer's own values must not move because a phone was added.
 */
describe("phoneSettings", () => {
  it("differs from the computer's settings only in the named values", () => {
    expect(phoneSettings(PHONE_VALUES)).toEqual({
      ...TRAINER_DEFAULTS,
      minIterations: 3000,
      maxIterations: 3000,
      maxSplats: 250_000,
      targetMemoryBytes: 400e6,
      denseStretch: "thin",
      prepareCapS: 900,
      lowMem: true,
    });
  });

  it("trains the same steps whatever the number of photos", () => {
    const s = phoneSettings(PHONE_VALUES);
    expect([0, 1, 20, 100, 300].map((n) => iterationBudget(n, s))).toEqual([
      3000, 3000, 3000, 3000, 3000,
    ]);
  });

  // Why: a fixed limit of 1200 s would cut 8,000 steps off on a slow
  // phone and report it as a slow run instead of a finished one.
  it("gives one second per three steps, and never less than the computer's limit", () => {
    const limit = (steps: number) =>
      phoneSettings({ ...PHONE_VALUES, steps }).deadlineS;
    expect(limit(3000)).toBe(1200);
    expect(limit(3600)).toBe(1200);
    expect(limit(3601)).toBe(1201);
    expect(limit(30_000)).toBe(10_000);
  });

  it("carries the values of the address", () => {
    expect(
      phoneSettings({
        steps: 8000,
        splats: 100_000,
        photomb: 200,
        metres: 15,
        photos: 60,
      }),
    ).toMatchObject({
      minIterations: 8000,
      maxIterations: 8000,
      maxSplats: 100_000,
      targetMemoryBytes: 200e6,
      windowM: 15,
      maxFrames: 60,
    });
  });
});

describe("TRAINER_DEFAULTS", () => {
  // Why: the first version is there to be looked at soon, on a computer as on
  // a phone; what else a computer trains with stays as it was.
  it("gives a computer's first version a phone's steps, and its own limits and splitting", () => {
    expect(TRAINER_DEFAULTS).toMatchObject({
      windowM: 30,
      maxFrames: 100,
      itersPerFrame: 150,
      minIterations: 3000,
      maxIterations: 3000,
      targetMemoryBytes: 700e6,
      deadlineS: 1200,
    });
    expect(TRAINER_DEFAULTS).not.toHaveProperty("maxSplats");
    expect(TRAINER_DEFAULTS).not.toHaveProperty("denseStretch");
    expect(TRAINER_DEFAULTS).not.toHaveProperty("lowMem");
    expect(TRAINER_DEFAULTS.prepareCapS).toBe(300);
  });
});
