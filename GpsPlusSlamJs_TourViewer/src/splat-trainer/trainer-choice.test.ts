/**
 * Why these tests matter: a phone has no console, so the values its settings
 * are tried with come from a hand-typed address, and a typo there must never
 * become NaN steps or a photo budget that fits nothing.
 */
import { describe, expect, it } from "vitest";

import { phoneValuesFrom, runProfile } from "./trainer-choice.js";
import {
  PHONE_VALUES,
  phoneSettings,
  TRAINER_DEFAULTS,
} from "./trainer-defaults.js";

describe("phoneValuesFrom", () => {
  const DEFAULTS = {
    steps: 3000,
    splats: 250_000,
    photomb: 400,
    metres: 90,
    photos: 300,
  };

  // Why: the values are for trials with a phone's settings; read anywhere else
  // they would change what a computer trains without anyone seeing it.
  it("reads the address only for exactly trainer=phone", () => {
    expect(phoneValuesFrom("?trainer=phone")).toEqual(DEFAULTS);
    const values = "steps=500&splats=50000&photomb=100&metres=10&photos=40";
    for (const trainer of ["", "PHONE", "phones", "gpu", "practice"]) {
      expect(phoneValuesFrom(`?trainer=${trainer}&${values}`)).toBeNull();
    }
    expect(phoneValuesFrom("")).toBeNull();
    expect(phoneValuesFrom(`?${values}`)).toBeNull();
  });

  it("reads the five values, their limits included", () => {
    expect(
      phoneValuesFrom(
        "?trainer=phone&steps=500&splats=50000&photomb=100&metres=10&photos=40",
      ),
    ).toEqual({
      steps: 500,
      splats: 50_000,
      photomb: 100,
      metres: 10,
      photos: 40,
    });
    expect(
      phoneValuesFrom(
        "?trainer=phone&steps=30000&splats=400000&photomb=700&metres=180&photos=300",
      ),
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
      expect(phoneValuesFrom(q), `${key}=${raw}`).toEqual(DEFAULTS);
    }
  });
});

describe("runProfile", () => {
  // Why: this is what lets a phone make a splat at the plain address; with a
  // computer's settings it runs out of memory, and a computer given a
  // phone's settings makes a poorer splat for nothing.
  it("gives a phone the phone's settings at the plain address", () => {
    expect(runProfile(null, true)).toEqual({
      name: "phone",
      settings: phoneSettings(PHONE_VALUES),
    });
  });

  it("keeps a computer's settings on a computer", () => {
    expect(runProfile(null, false)).toEqual({
      name: "computer",
      settings: TRAINER_DEFAULTS,
    });
  });

  it("takes the address's values on any device", () => {
    const asked = { ...PHONE_VALUES, steps: 500 };
    for (const handheld of [true, false]) {
      expect(runProfile(asked, handheld)).toEqual({
        name: "phone",
        settings: phoneSettings(asked),
      });
    }
  });
});
