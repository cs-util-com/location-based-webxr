// The loudness that opens a mouth or stretches a head.
import { describe, expect, it } from "vitest";

import { loudAt, loudnessOf, sentenceSeconds } from "./speech.js";

describe("loudnessOf", () => {
  // Why this test matters: a head that shakes with every wave of a vowel, or
  // stays open in a pause, does not look like speech.
  it("rises at once, falls softly, and is silent in silence", () => {
    const rate = 1000;
    const samples = Float32Array.from({ length: 400 }, (_, n) => (n >= 100 && n < 200 ? Math.sin(n) : 0));
    const loud = loudnessOf(samples, rate);
    expect(loud.slice(0, 5)).toEqual([0, 0, 0, 0, 0]);
    expect(loud[5]).toBeGreaterThan(0.8);
    expect(loud[10]).toBeGreaterThan(0.4);
    expect(loud[19]).toBeLessThan(0.1);
    expect(Math.max(...loudnessOf(new Float32Array(100), rate))).toBe(0);
  });
});

describe("loudAt", () => {
  // Why this test matters: a figure must close its mouth when it is done.
  it("speaks, and is quiet before and after", () => {
    const seconds = sentenceSeconds();
    const all = Array.from({ length: 100 }, (_, i) => loudAt((i / 100) * seconds));
    expect(Math.max(...all)).toBeGreaterThan(0.8);
    expect([loudAt(-1), loudAt(seconds + 0.01), loudAt(1, 0)]).toEqual([0, 0, 0]);
  });
});
