import { describe, expect, it } from "vitest";

import {
  CLOUD_FAR,
  cloudFarEdge,
  cloudGrazing,
  cloudLimbSlope,
  GLOBE_CLOUD_FAR_GLSL,
} from "./globe-cloud-far.js";

describe("the clouds far away at a low sun", () => {
  // Why this test matters: a pixel near the horizon is much longer on the deck
  // than wide. Read for its width, neighbouring rows met unrelated clouds and
  // the far clouds broke into rows of dots. The size read has to grow as the
  // view flattens, half of the way (in factors) from the width to the length.
  it("reads a larger piece of the deck the flatter the view", () => {
    expect(cloudGrazing(1, 1)).toBe(1);
    let last = 1;
    for (let slope = 1; slope >= CLOUD_FAR.leastSlope; slope -= 0.01) {
      const size = cloudGrazing(slope, 1);
      expect(size).toBeGreaterThanOrEqual(last);
      expect(size ** 2).toBeCloseTo(1 / slope, 6);
      last = size;
    }
    // Level rays: no endless size.
    expect(cloudGrazing(0, 1)).toBe(cloudGrazing(CLOUD_FAR.leastSlope, 1));
  });

  // Why this test matters: from high up an edge ended within one pixel and the
  // clouds looked cut out. Near by the clouds keep their shape.
  it("softens an edge as the pixels grow against the clouds", () => {
    expect(cloudFarEdge(0, 1)).toBe(1);
    expect(cloudFarEdge(0.001, 1)).toBeGreaterThan(0.98);
    expect(cloudFarEdge(0.25, 1)).toBeCloseTo(0.25);
    expect(cloudFarEdge(0.5, 1)).toBeLessThan(cloudFarEdge(0.25, 1));
  });

  // Why this test matters: seen from 7.5 km up, the flattest ray that still
  // meets the ground crosses the deck (3 km) at a slope of 0.031. The day's
  // fade ends below that, so the last rows stood whole and lit on the horizon.
  it("fades the last clouds before the horizon at a low sun", () => {
    const flattest = Math.sqrt((2 * 3) / 6371);
    expect(flattest).toBeGreaterThan(cloudLimbSlope(0.03, 0));
    expect(flattest).toBeLessThan(0.5 * cloudLimbSlope(0.03, 1));
    expect(cloudLimbSlope(0.03, 0)).toBe(0.03);
  });

  // Why this test matters: the day's clouds were judged as they are.
  it("changes nothing by day", () => {
    for (const x of [0, 0.02, 0.3, 1]) {
      expect(cloudGrazing(x, 0)).toBe(1);
      expect(cloudFarEdge(x, 0)).toBe(1);
    }
  });

  it("refuses what is out of range, and bakes its numbers", () => {
    for (const bad of [-0.1, 1.1, Number.NaN]) {
      expect(() => cloudGrazing(bad, 1)).toThrow(RangeError);
      expect(() => cloudGrazing(0.5, bad)).toThrow(RangeError);
      expect(() => cloudFarEdge(0.5, bad)).toThrow(RangeError);
    }
    expect(() => cloudFarEdge(-1, 1)).toThrow(RangeError);
    expect(GLOBE_CLOUD_FAR_GLSL).toContain("max( slope, 0.0200000000 )");
    expect(GLOBE_CLOUD_FAR_GLSL).toContain("12.0000000 * share * pixelShare");
  });
});
