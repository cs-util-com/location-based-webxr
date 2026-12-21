import { describe, expect, it } from "vitest";

import { worldBrightnessAt, worldGroundAt } from "./world-ground.js";

describe("worldGroundAt", () => {
  // Why this matters: the ground at street level is the city's own picture;
  // any of these numbers reaching down there would change the near view.
  it("is the city's own ground up to 1.5 km: the neutral, whole paint, a 40 m edge", () => {
    for (const m of [0, 2, 300, 1500]) {
      expect(worldGroundAt(m)).toEqual({
        landMix: 0,
        seaMix: 0,
        paint: 1,
        paintSea: 1,
        edgeM: 40,
      });
    }
  });

  // Why this matters: from far out only the satellite picture may be left, or
  // the painted map stands as a rectangle in it.
  it("is the satellite picture from 15 km, with no paint on the land", () => {
    const far = worldGroundAt(15_000);
    expect(far.landMix).toBeCloseTo(1, 9);
    expect(far.paint).toBeCloseTo(0, 9);
    expect(far.edgeM).toBeCloseTo(2000, 6);
  });

  // Why this matters: from 15 km on the painted water alone ended in the
  // straight line of the map's edge in a river; it goes later than the land.
  it("keeps the painted water to 10 km and has none from 30 km", () => {
    expect(worldGroundAt(10_000).paintSea).toBeCloseTo(1, 9);
    expect(worldGroundAt(10_000).paint).toBeLessThan(0.2);
    expect(worldGroundAt(15_000).paintSea).toBeGreaterThan(0.5);
    expect(worldGroundAt(15_000).paintSea).toBeLessThan(0.9);
    expect(worldGroundAt(30_000).paintSea).toBeCloseTo(0, 9);
  });

  // Why this matters: the globe's own water is there from its first frame, at
  // 2 km. A coast outside the painted map has to run on into the city.
  it("has the picture's water on both sides once the globe is drawn", () => {
    expect(worldGroundAt(2000).seaMix).toBeCloseTo(1, 9);
  });

  // Why this matters: the far edge is wide enough that a map 7 km across
  // blends into the picture, and it is whole by 8 km, where that was measured.
  it("has the painted map's far edge, 2 km, from 8 km on", () => {
    expect(worldGroundAt(8000).edgeM).toBeCloseTo(2000, 6);
    expect(worldGroundAt(3000).edgeM).toBeLessThan(1000);
  });

  // Why this matters: a step in any of them is a flash in the zoom.
  it("has no jump anywhere on the way out", () => {
    let last = worldGroundAt(1000);
    for (let m = 1000; m < 200_000; m *= 1.005) {
      const now = worldGroundAt(m);
      expect(Math.abs(now.landMix - last.landMix)).toBeLessThan(0.02);
      expect(Math.abs(now.seaMix - last.seaMix)).toBeLessThan(0.03);
      expect(Math.abs(now.paint - last.paint)).toBeLessThan(0.02);
      expect(Math.abs(now.paintSea - last.paintSea)).toBeLessThan(0.03);
      expect(Math.abs(now.edgeM - last.edgeM)).toBeLessThan(15);
      last = now;
    }
  });
});

describe("worldBrightnessAt", () => {
  // Why this matters: the steps are for the dark middle distance only; the
  // near view and the far globe have their own, settled brightness.
  it("changes nothing under 8 km and from 60 km on, in every step", () => {
    for (const light of [1, 2, 3] as const) {
      for (const m of [100, 3000, 8000, 60_000, 1e6, 2e7]) {
        expect(worldBrightnessAt(light, m)).toBeCloseTo(1, 9);
      }
    }
  });

  // Why this matters: the first step is the default, so it must be today's
  // light, and a person can only choose between steps that differ.
  it("rises by step between 15 and 30 km, and the first step is no change", () => {
    for (const m of [15_000, 20_000, 30_000]) {
      const [one, two, three] = ([1, 2, 3] as const).map((light) =>
        worldBrightnessAt(light, m),
      );
      expect(one).toBe(1);
      expect(two).toBeGreaterThan(1.2);
      expect(three).toBeGreaterThan(two! * 1.2);
    }
  });
});
