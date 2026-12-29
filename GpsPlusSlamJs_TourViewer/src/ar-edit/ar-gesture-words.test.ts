/**
 * Why these tests matter: the hint is all that tells a creator what the
 * fingers can do. One for something this item cannot do makes them try in
 * vain, and one that never goes is a line over the camera for good.
 */
import { describe, expect, it } from "vitest";

import type { ArEditKind } from "./ar-gesture.js";
import {
  GESTURE_HINTS,
  hasEdit,
  nextHint,
  valueText,
} from "./ar-gesture-words.js";
import { phoneView } from "./ar-test-view.js";

const ALL = { turns: true, sizes: true, lifts: true, sinks: false };

describe("the hint", () => {
  it("names one gesture at a time, each until it was used", () => {
    const used: ArEditKind[] = [];
    const seen: string[] = [];
    for (let hint = nextHint(ALL, used); hint !== "";) {
      seen.push(hint);
      used.push(GESTURE_HINTS.find(([, text]) => text === hint)![0]);
      hint = nextHint(ALL, used);
    }
    expect(seen).toEqual(GESTURE_HINTS.map(([, text]) => text));
  });

  it("names nothing the item cannot do", () => {
    const pin = { turns: false, sizes: false, lifts: true, sinks: false };
    expect(nextHint(pin, ["move"])).toMatch(/height\.$/);
    // Only what can be pushed into the ground is said to be.
    expect(nextHint({ ...pin, sinks: true }, ["move"])).toMatch(/ground\.$/);
    expect(nextHint(pin, ["move", "lift"])).toBe("");
    expect(hasEdit(pin, "turn")).toBe(false);
  });
});

describe("the value", () => {
  const pose = { x: 0, z: -3, liftM: 0.5, headingDeg: 350, sizeM: 12.34 };
  // Why: pushed on past the ground the item is hidden bit by bit, and the
  // number must say so in words: a height below nothing means nothing.
  it.each([
    [0, "0.00 m"],
    [-0.004, "0.00 m"],
    [-0.2, "20 cm in the ground"],
    [-0.996, "1.00 m in the ground"],
    [-1.234, "1.23 m in the ground"],
  ])("of a height of %s m is %s", (liftM, text) => {
    expect(valueText("lift", phoneView(), pose, { ...pose, liftM })).toBe(text);
  });

  it.each([
    ["move", "3.00 m"],
    ["size", "12.3 m"],
    ["lift", "0.50 m"],
    // Past north it counts on, not back by almost a full turn.
    ["turn", "20°"],
  ] as const)("of a %s is short", (kind, text) => {
    const now = { ...pose, headingDeg: 10 };
    expect(valueText(kind, phoneView(), pose, now)).toBe(text);
  });
});
