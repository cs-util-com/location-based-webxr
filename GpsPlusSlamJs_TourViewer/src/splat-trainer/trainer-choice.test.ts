/**
 * Why these tests matter: the practice trainer must never be the silent
 * default of the real page, and a hand-typed address must never turn into
 * NaN timings or an unknown graphics state.
 */
import { describe, expect, it } from "vitest";

import { runProfile, trainerChoiceFrom } from "./trainer-choice.js";
import { sharperSettings } from "./sharper-settings.js";
import {
  PHONE_VALUES,
  phoneSettings,
  TRAINER_DEFAULTS,
} from "./trainer-defaults.js";

describe("trainerChoiceFrom", () => {
  // Why: the real trainer is the page's default; the practice one runs
  // only on its exact flag, so it can never stand in silently.
  it("is the GPU trainer without a query or with a value it does not know", () => {
    expect(trainerChoiceFrom("")).toEqual({
      trainer: "gpu",
      gpu: "ready",
      pace: 1,
      lost: null,
      memory: null,
      sharperMemory: null,
      poor: false,
    });
    expect(trainerChoiceFrom("?trainer=fake").trainer).toBe("gpu");
    expect(trainerChoiceFrom("?trainer=gpu").trainer).toBe("gpu");
    expect(trainerChoiceFrom("?trainer=PRACTICE").trainer).toBe("gpu");
  });

  it("reads the practice flags", () => {
    expect(
      trainerChoiceFrom("?trainer=practice&pace=40&gpu=integrated"),
    ).toEqual({
      trainer: "practice",
      gpu: "integrated",
      pace: 40,
      lost: null,
      memory: null,
      sharperMemory: null,
      poor: false,
    });
    // Which stretch loses the graphics card on its first try (1-based).
    expect(trainerChoiceFrom("?trainer=practice&lost=2").lost).toBe(2);
    // Which piece runs out of memory twice, and which one's sharper version.
    expect(
      trainerChoiceFrom("?trainer=practice&memory=3&sharpermemory=1&poor=1"),
    ).toMatchObject({ memory: 3, sharperMemory: 1, poor: true });
    expect(trainerChoiceFrom("?trainer=practice&gpu=no-webgpu").gpu).toBe(
      "no-webgpu",
    );
  });

  // Why: it is on trial; an address that only looks like it must not make
  // people wait for something they did not ask for.
  it("asks for corrected positions only for exactly positions=exact", () => {
    for (const q of ["", "?trainer=phone", "?trainer=practice"]) {
      const and = q === "" ? "?" : `${q}&`;
      expect(trainerChoiceFrom(q)).not.toHaveProperty("exactPositions");
      expect(trainerChoiceFrom(`${and}positions=exact`).exactPositions).toBe(
        true,
      );
      for (const bad of ["", "EXACT", "recorded", "1", "exact%20"])
        expect(trainerChoiceFrom(`${and}positions=${bad}`)).not.toHaveProperty(
          "exactPositions",
        );
    }
  });

  it("falls back on values it does not know, never NaN", () => {
    const c = trainerChoiceFrom("?trainer=practice&pace=fast&gpu=quantum");
    expect(c.pace).toBe(1);
    expect(c.gpu).toBe("ready");
    expect(trainerChoiceFrom("?pace=-3").pace).toBe(1);
    expect(trainerChoiceFrom("?pace=Infinity").pace).toBe(1);
    for (const bad of ["0", "-1", "1.5", "two", ""]) {
      expect(
        trainerChoiceFrom(`?lost=${bad}&memory=${bad}&sharpermemory=${bad}`),
      ).toMatchObject({ lost: null, memory: null, sharperMemory: null });
    }
  });
});

/**
 * Why these tests matter: a phone has no console, so the values its settings
 * are tried with come from a hand-typed address, and a typo there must never
 * become NaN steps or a photo budget that fits nothing.
 */
describe("trainerChoiceFrom with the phone's address", () => {
  const DEFAULTS = {
    steps: 3000,
    splats: 250_000,
    photomb: 400,
    metres: 90,
    photos: 300,
  };

  it("runs the phone settings only for exactly trainer=phone", () => {
    const c = trainerChoiceFrom("?trainer=phone");
    expect(c.trainer).toBe("phone");
    expect(c.phone).toEqual(DEFAULTS);
    expect(trainerChoiceFrom("?trainer=PHONE").trainer).toBe("gpu");
    expect(trainerChoiceFrom("?trainer=phones").trainer).toBe("gpu");
  });

  it("reads the five values, their limits included", () => {
    expect(
      trainerChoiceFrom(
        "?trainer=phone&steps=500&splats=50000&photomb=100&metres=10&photos=40",
      ).phone,
    ).toEqual({
      steps: 500,
      splats: 50_000,
      photomb: 100,
      metres: 10,
      photos: 40,
    });
    expect(
      trainerChoiceFrom(
        "?trainer=phone&steps=30000&splats=400000&photomb=700&metres=180&photos=300",
      ).phone,
    ).toEqual({
      steps: 30_000,
      splats: 400_000,
      photomb: 700,
      metres: 180,
      photos: 300,
    });
  });

  it.each([
    ["steps", 500, 30_000],
    ["splats", 50_000, 400_000],
    ["photomb", 100, 700],
    ["metres", 10, 180],
    ["photos", 40, 300],
  ] as const)("falls back to the default for a bad %s", (key, min, max) => {
    const bad = [
      String(min - 1),
      String(max + 1),
      `${String(min)}.5`,
      `-${String(min)}`,
      "",
      "many",
      "1e3",
      "NaN",
      "Infinity",
      "0x200",
    ];
    for (const raw of bad) {
      const q = `?trainer=phone&${key}=${encodeURIComponent(raw)}`;
      expect(trainerChoiceFrom(q).phone, `${key}=${raw}`).toEqual(DEFAULTS);
    }
  });

  // Why: the values are for the phone trial; read anywhere else they would
  // change what a computer trains without anyone seeing it.
  it("reads the values only together with trainer=phone", () => {
    const q = "steps=500&splats=50000&photomb=100&metres=10&photos=40";
    expect(trainerChoiceFrom(`?${q}`).phone).toBeUndefined();
    expect(trainerChoiceFrom(`?trainer=practice&${q}`).phone).toBeUndefined();
  });
});

describe("runProfile", () => {
  // Why: this is what lets a phone make a splat at the plain address; with a
  // computer's settings it runs out of memory, and a computer given a
  // phone's settings makes a poorer splat for nothing.
  it("gives a phone the phone's settings at the plain address", () => {
    expect(runProfile(trainerChoiceFrom(""), true)).toEqual({
      name: "phone",
      settings: {
        first: phoneSettings(PHONE_VALUES),
        sharper: sharperSettings("phone", phoneSettings(PHONE_VALUES)),
      },
    });
    expect(runProfile(trainerChoiceFrom("?trainer=practice"), true).name).toBe(
      "phone",
    );
  });

  it("keeps a computer's settings on a computer", () => {
    expect(runProfile(trainerChoiceFrom(""), false)).toEqual({
      name: "computer",
      settings: {
        first: TRAINER_DEFAULTS,
        sharper: sharperSettings("computer", TRAINER_DEFAULTS),
      },
    });
  });

  it("takes the address's values with trainer=phone alone, on any device", () => {
    const steps = (q: string, handheld: boolean) =>
      runProfile(trainerChoiceFrom(q), handheld).settings.first.minIterations;
    expect(steps("?trainer=phone&steps=500", false)).toBe(500);
    expect(steps("?trainer=phone&steps=500", true)).toBe(500);
    expect(steps("?steps=500", true)).toBe(PHONE_VALUES.steps);
  });
});
