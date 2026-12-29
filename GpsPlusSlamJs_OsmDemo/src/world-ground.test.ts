import { describe, expect, it } from "vitest";

import { WORLD_GROUND, worldGroundAt } from "./world-ground.js";
import { WORLD_HAND_OVER } from "./world-hand-over.js";

describe("worldGroundAt", () => {
  // Why this matters: the ground at street level is the city's own picture;
  // any of these numbers reaching down there would change the near view.
  it("is the city's own ground up to 1.5 km: the neutral, whole paint, a 40 m edge", () => {
    for (const m of [0, 2, 300, 1500]) {
      expect(worldGroundAt(m)).toEqual({
        landMix: 0,
        seaMix: 0,
        picture: 0,
        paint: 1,
        edgeM: 40,
        lift: 0,
      });
    }
  });

  // Why this matters: the painted land once left at 3 to 15 km for the dark
  // satellite picture, and the whole view turned dark in one turn of the
  // wheel. The fields and forests stay while they can be told apart.
  it("keeps the painted map whole to 10 km and the map's colours to 60 km", () => {
    expect(worldGroundAt(10_000).paint).toBeCloseTo(1, 9);
    expect(worldGroundAt(60_000).picture).toBeCloseTo(0, 9);
    expect(worldGroundAt(600_000).picture).toBeCloseTo(1, 9);
  });

  // Why this matters: the painted map is a square on the Earth and the houses
  // stand in it. Where they are left out, nothing of them may be left to see.
  it("has nothing of the map and the houses left where they are left out", () => {
    expect(WORLD_GROUND.paintToM).toBeLessThanOrEqual(
      WORLD_HAND_OVER.hideNearM,
    );
    const gone = worldGroundAt(WORLD_HAND_OVER.hideNearM);
    expect(gone.paint).toBeCloseTo(0, 9);
    expect(gone.landMix).toBeCloseTo(1, 9);
  });

  // Why this matters: the globe's own water is there from its first frame, at
  // 2 km. A coast outside the painted map has to run on into the city.
  it("has the picture's water on both sides once the globe is drawn", () => {
    expect(worldGroundAt(2000).seaMix).toBeCloseTo(1, 9);
  });

  // Why this matters: from far out the map is a patch; with a narrow edge it
  // is a cut-out one. Near by, the edge must not eat the fields in view.
  it("widens the painted map's soft edge on the way out", () => {
    expect(worldGroundAt(8000).edgeM).toBeGreaterThan(2500);
    expect(worldGroundAt(16_000).edgeM).toBeCloseTo(4500, 6);
    expect(worldGroundAt(3000).edgeM).toBeLessThan(1000);
  });

  // Why this matters: a step in any of them is a flash in the zoom.
  it("has no jump anywhere on the way out", () => {
    let last = worldGroundAt(1000);
    for (let m = 1000; m < 2_000_000; m *= 1.005) {
      const now = worldGroundAt(m);
      expect(Math.abs(now.landMix - last.landMix)).toBeLessThan(0.02);
      expect(Math.abs(now.seaMix - last.seaMix)).toBeLessThan(0.03);
      expect(Math.abs(now.picture - last.picture)).toBeLessThan(0.02);
      expect(Math.abs(now.paint - last.paint)).toBeLessThan(0.02);
      expect(Math.abs(now.edgeM - last.edgeM)).toBeLessThan(20);
      last = now;
    }
  });
});
