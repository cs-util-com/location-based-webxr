import { PIECE_M } from "gps-plus-slam-app-framework/ar/walk-window-settings";
import { describe, expect, it } from "vitest";

import {
  PHONE_VALUES,
  phoneSettings,
  TRAINER_DEFAULTS,
} from "./trainer-defaults.js";
import { iterationBudget, photoScale } from "./training-budget.js";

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
      prepareCapS: 1800,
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

  // Why: the reach into the neighbour hides the seam. It is a length on the
  // ground, so it must not grow or shrink when the pieces do.
  it("reaches 7.5 m into the neighbour, whatever the length of a piece", () => {
    for (const metres of [10, 30, PIECE_M, 180]) {
      const s = phoneSettings({ ...PHONE_VALUES, metres });
      expect(s.windowM * s.overlapFraction).toBeCloseTo(7.5);
    }
  });

  // Why: three times the photos in the same memory must shrink them, not
  // refuse the walk.
  it("fits 300 photos into a phone's photo memory by making them smaller", () => {
    const s = phoneSettings(PHONE_VALUES);
    const fit = photoScale(300, 1600, 1200, s.targetMemoryBytes, {
      ...s,
      minShortSidePx: 240,
    });
    expect(fit.kind).toBe("fits");
  });
});

describe("TRAINER_DEFAULTS", () => {
  // Why: the first version is there to be looked at soon, on a computer as on
  // a phone. A piece is as long and has as many photos on both: one training
  // over more metres showed the unseen photos better than several short ones.
  it("gives a computer a phone's steps, length and photos, and its own memory", () => {
    expect(TRAINER_DEFAULTS).toMatchObject({
      windowM: 90,
      maxFrames: 300,
      itersPerFrame: 150,
      minIterations: 3000,
      maxIterations: 3000,
      targetMemoryBytes: 700e6,
      deadlineS: 1200,
    });
    expect(TRAINER_DEFAULTS).not.toHaveProperty("maxSplats");
    expect(TRAINER_DEFAULTS).not.toHaveProperty("lowMem");
    expect(TRAINER_DEFAULTS.prepareCapS).toBe(600);
    expect(TRAINER_DEFAULTS.windowM).toBe(PIECE_M);
    expect(
      TRAINER_DEFAULTS.windowM * TRAINER_DEFAULTS.overlapFraction,
    ).toBeCloseTo(7.5);
  });
});
