import { describe, expect, it } from "vitest";

import { createHazeNoise, evenlySpread } from "./haze-noise.js";

describe("evenlySpread", () => {
  // WHY THIS TEST MATTERS. A look says how much of the land lies under a bank.
  // The sky's noise has most of its values near the middle, so a threshold in it
  // says nothing of the kind: a small step there closes all gaps at once.
  it("makes a threshold the share of the land below it", () => {
    const { data } = createHazeNoise().image;
    const values = data as Uint8Array;
    for (const share of [0.2, 0.35, 0.5, 0.75]) {
      const below = values.filter((v) => v < 255 * share).length;
      expect(below / values.length, String(share)).toBeCloseTo(share, 1);
    }
  });

  // WHY: the banks keep their shape; only how steep the noise is may change.
  it("keeps the order and leaves the given values alone", () => {
    const given = new Uint8Array([9, 200, 9, 30, 31]);
    const spread = evenlySpread(given);
    expect([...given]).toEqual([9, 200, 9, 30, 31]);
    expect(spread[0]).toBe(spread[2]);
    expect(spread[0]).toBeLessThan(spread[3]!);
    expect(spread[3]).toBeLessThan(spread[4]!);
    expect(spread[4]).toBeLessThan(spread[1]!);
  });
});
