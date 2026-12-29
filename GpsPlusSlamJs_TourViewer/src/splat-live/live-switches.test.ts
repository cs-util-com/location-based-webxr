import { describe, expect, it } from "vitest";

import { exactPositions, liveSwitches, switchesText } from "./live-switches.js";

describe("liveSwitches", () => {
  // Why this test matters: a bad result on a phone is traced to one part by
  // switching it off alone, so each must be on by default and end by itself.
  it("has everything on, and ends one part at a time", () => {
    const all = liveSwitches("");
    expect(all).toEqual({
      ...{ discs: true, small: true, steps: true },
      ...{ round: true, far: true, fullColour: false, early: true },
    });
    for (const key of [
      ...["discs", "small", "steps"],
      ...["round", "far", "early"],
    ] as const) {
      expect(liveSwitches(`?${key}=0`)).toEqual({ ...all, [key]: false });
    }
    expect(liveSwitches("?colour=full")).toEqual({ ...all, fullColour: true });
  });

  // Why this test matters: `steps` is also the trainer page's number of steps;
  // giving one must not switch the step sizes off.
  it("reads a number of steps as no switch", () => {
    expect(liveSwitches("?trainer=phone&steps=500").steps).toBe(true);
    expect(liveSwitches("?steps=500&steps=0").steps).toBe(false);
  });

  // Why this test matters: a pasted log is all that tells what was switched.
  it("names every switch for the log", () => {
    expect(switchesText(liveSwitches("?discs=0&colour=full"), true)).toBe(
      "switches: discs off, small photos on, step sizes on, no thin discs on, far background on, colour full, early on, positions exact",
    );
  });
});

// Why this test matters: a splat on the recorded positions is much blurrier, so
// nobody may get one without asking for it.
it("corrects the positions unless the address asks for the recorded ones", () => {
  for (const q of ["", "?positions=exact", "?positions=", "?trainer=phone"]) {
    expect(exactPositions(q)).toBe(true);
  }
  expect(exactPositions("?positions=recorded")).toBe(false);
});

// Why this test matters: only the requested experiment should ask for AR.
it("opts into AR explicitly and records it in the switches line", () => {
  const ar = liveSwitches("?beside=ar");
  expect(ar.besideAr).toBe(true);
  expect(switchesText(ar, false)).toContain("beside=ar");
  expect(liveSwitches("?beside=yes")).toEqual(liveSwitches(""));
});
