/**
 * Why these tests matter: the practice trainer must never be the silent
 * default of the real page, and a hand-typed address must never turn into
 * NaN timings or an unknown graphics state.
 */
import { describe, expect, it } from "vitest";

import { trainerChoiceFrom } from "./trainer-choice.js";

describe("trainerChoiceFrom", () => {
  // Why: the real trainer is the page's default; the practice one runs
  // only on its exact flag, so it can never stand in silently.
  it("is the GPU trainer without a query or with a value it does not know", () => {
    expect(trainerChoiceFrom("")).toEqual({
      trainer: "gpu",
      gpu: "ready",
      pace: 1,
      lost: null,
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
    });
    // Which stretch loses the graphics card on its first try (1-based).
    expect(trainerChoiceFrom("?trainer=practice&lost=2").lost).toBe(2);
    expect(trainerChoiceFrom("?trainer=practice&gpu=no-webgpu").gpu).toBe(
      "no-webgpu",
    );
  });

  it("falls back on values it does not know, never NaN", () => {
    const c = trainerChoiceFrom("?trainer=practice&pace=fast&gpu=quantum");
    expect(c.pace).toBe(1);
    expect(c.gpu).toBe("ready");
    expect(trainerChoiceFrom("?pace=-3").pace).toBe(1);
    expect(trainerChoiceFrom("?pace=Infinity").pace).toBe(1);
    for (const bad of ["0", "-1", "1.5", "two", ""]) {
      expect(trainerChoiceFrom(`?lost=${bad}`).lost).toBeNull();
    }
  });
});

/**
 * Why these tests matter: the phone's address is the one way past the
 * page's refusal, and it is typed by hand, so it must open for its exact
 * word only, and a mistyped number must run the default, never NaN steps
 * or a splat count the phone cannot hold.
 */
describe("trainerChoiceFrom with the phone's address", () => {
  const DEFAULTS = {
    steps: 3000,
    splats: 250_000,
    photomb: 400,
    metres: 30,
    photos: 100,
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
        "?trainer=phone&steps=30000&splats=400000&photomb=700&metres=30&photos=300",
      ).phone,
    ).toEqual({
      steps: 30_000,
      splats: 400_000,
      photomb: 700,
      metres: 30,
      photos: 300,
    });
  });

  it.each([
    ["steps", 500, 30_000],
    ["splats", 50_000, 400_000],
    ["photomb", 100, 700],
    ["metres", 10, 30],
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
