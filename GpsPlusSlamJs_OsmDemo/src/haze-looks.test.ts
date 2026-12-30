import { describe, expect, it } from "vitest";
import * as THREE from "three";

import {
  HAZE_LOOKS,
  hazeCoverAt,
  hazeLight,
  hazeLookDepth,
  hazeMixOf,
  hazeOver,
} from "./haze-looks.js";

const luma = ({ x, y, z }: THREE.Vector3) =>
  0.2126 * x + 0.7152 * y + 0.0722 * z;

describe("hazeLight", () => {
  const sky = new THREE.Vector3(0.02, 0.03, 0.06);
  const at = (deg: number) => {
    const up = Math.sin((deg * Math.PI) / 180);
    const sun = new THREE.Vector3(0.35, 0.2, 0.1);
    const level = sky.clone().addScaledVector(sun, Math.max(0, up));
    return { level, light: hazeLight(level, sun, up, new THREE.Vector3()) };
  };

  // WHY THIS TEST MATTERS. At a low sun the air high above is still lit while
  // the ground is nearly dark. Haze in that air's colour glowed at the city's
  // edge; it lies on the ground, so it may only be as bright as the ground's
  // own light makes it, plus the little a flat sun gives to upright drops.
  it("follows the light on the ground down to sunset, and gets warmer", () => {
    for (const deg of [60, 30, 20]) {
      const { level, light } = at(deg);
      expect(luma(light) / luma(level), String(deg)).toBeLessThan(1.25);
      expect(luma(light) / luma(level), String(deg)).toBeGreaterThan(0.99);
    }
    for (const deg of [10, 5, 2, 0.5, 0]) {
      const { level, light } = at(deg);
      expect(luma(light) / luma(level), String(deg)).toBeLessThan(2.5);
    }
    const warmth = (v: THREE.Vector3) => v.x / v.z;
    // Warm to the eye too: the looks' bluish white must not turn it grey.
    expect(warmth(at(5).light)).toBeGreaterThan(1.6 * warmth(at(5).level));
    // No sun, no light of its own.
    const night = at(-6);
    expect(night.light.toArray()).toEqual(night.level.toArray());
  });
});

describe("the haze's colour by day", () => {
  // WHY THIS TEST MATTERS. Fog is white by day whatever the light's own tone:
  // drops scatter every colour alike and the eye takes daylight for white. With
  // the sun's cream or a sky the page could not read, the banks glowed yellow.
  it("is white from 21 degrees of sun on, in a warm light too, as bright as before", () => {
    const sun = new THREE.Vector3(0.4, 0.34, 0.24);
    for (const deg of [21, 30, 45, 65, 90]) {
      const up = Math.sin((deg * Math.PI) / 180);
      const level = sun.clone().multiplyScalar(up);
      const light = hazeLight(level, sun, up, new THREE.Vector3());
      expect(light.x / light.z, String(deg)).toBeLessThan(1.1);
      expect(luma(light), String(deg)).toBeCloseTo(luma(level), 5);
    }
  });

  // WHY: half a bank over a yellow green meadow is cream when the two colours
  // are only mixed. The drops between take the ground's hue away sooner than
  // its brightness.
  it("takes a meadow's hue sooner than its brightness", () => {
    const meadow = new THREE.Vector3(0.2, 0.3, 0.03);
    const fog = new THREE.Vector3(0.6, 0.6, 0.6);
    const yellow = (v: THREE.Vector3) => Math.min(v.x, v.y) / v.z;
    const plain = meadow.clone().lerp(fog, 0.5);
    const seen = hazeOver(meadow, fog, 0.5);
    expect(yellow(plain)).toBeGreaterThan(1.25);
    expect(yellow(seen)).toBeLessThan(1.12);
    expect(luma(seen)).toBeCloseTo(luma(plain), 5);
    // Nothing in the way changes nothing, and a whole bank is all fog.
    expect(hazeOver(meadow, fog, 1).distanceTo(meadow)).toBeLessThan(1e-9);
    expect(hazeOver(meadow, fog, 0).distanceTo(fog)).toBeLessThan(1e-9);
  });
});

describe("hazeLookDepth", () => {
  const AIR = { densityPerM: 1 / 150, heightM: 23, softM: 300 };
  const depth = (up: number, wayM: number, beyondM: number) =>
    hazeLookDepth({ up, wayM, beyondM }, AIR);

  // WHY THIS TEST MATTERS. A depth that is no number blacks a pixel out, and
  // the level view, where the closed form divides by the rise, is the horizon.
  it("is a finite number from 0 for every view, also at the horizon", () => {
    for (const up of [-1, -0.3, -1e-4, -1e-9, 0, 1e-9, 1e-4, 0.3, 1]) {
      for (const wayM of [0, 1, 900, 40_000, 1e7]) {
        for (const beyondM of [0, 1e-3, 500, 40_000]) {
          const value = depth(up, wayM, beyondM);
          expect(value, `${up} ${wayM} ${beyondM}`).toBeGreaterThanOrEqual(0);
          expect(value).toBeLessThan(Infinity);
        }
      }
    }
    // And no step there.
    expect(depth(-1e-7, 3000, 1500)).toBeCloseTo(depth(1e-7, 3000, 1500), 3);
  });

  // WHY: the haze is low. A mountain that rises beyond the city must stand out
  // of it, while level land at the same distance is in it.
  it("leaves a rising mountain clear and covers level land", () => {
    expect(depth(-0.01, 6000, 4000)).toBeGreaterThan(2);
    expect(depth(0.12, 6000, 4000)).toBeLessThan(0.05);
  });
});

describe("hazeCoverAt", () => {
  const at = (deg: number, sunEast: number) =>
    hazeCoverAt(0.5, {
      sunUp: Math.sin((deg * Math.PI) / 180),
      sunEast: sunEast * Math.cos((deg * Math.PI) / 180),
    });

  // WHY THIS TEST MATTERS. Ground fog under a high summer sun looks wrong, and
  // none at all would show the city's edge again: few banks, never no banks.
  it("has most banks in the morning and few at a summer noon", () => {
    const morning = at(12, 1);
    const evening = at(12, -1);
    const summerNoon = at(64, 0);
    const winterNoon = at(16, 0);
    expect(morning).toBeGreaterThan(1.2 * evening);
    expect(evening).toBeCloseTo(0.5);
    expect(winterNoon).toBeCloseTo(0.5);
    expect(summerNoon).toBeLessThan(0.7 * winterNoon);
    expect(summerNoon).toBeGreaterThan(0.5 * winterNoon);
  });

  // WHY: the page's clock can run. A step in the cover would make banks jump.
  it("changes without a step through a day", () => {
    let before = at(0, 1);
    for (let hour = 0; hour <= 180; hour++) {
      const way = (hour * Math.PI) / 180;
      const now = hazeCoverAt(0.5, {
        sunUp: Math.sin(way) * 0.9,
        sunEast: Math.cos(way),
      });
      expect(Math.abs(now - before), String(hour)).toBeLessThan(0.02);
      before = now;
    }
  });
});

describe("HAZE_LOOKS", () => {
  const keys = Object.keys(HAZE_LOOKS) as (keyof typeof HAZE_LOOKS)[];

  // WHY: a link names a look by its key, and a look without its function stops
  // every lit material from compiling.
  it("has the single looks and four mixes, each with its function", () => {
    expect(keys).toEqual(["a", "b", "c", "d", "m1", "m2", "m3", "m4"]);
    for (const key of keys) {
      expect(HAZE_LOOKS[key].glsl, key).toContain("vec3 atmLayerLook(");
      expect(HAZE_LOOKS[key].glsl.includes("hazeMix"), key).toBe(
        hazeMixOf(key) !== undefined,
      );
    }
  });

  // WHY THIS TEST MATTERS. "land" is the surface of one pixel, with the hard edge of
  // a mapped river. A bank or a haze that follows it stands on the picture as a
  // patch cut out in the river's shape.
  it("lets no mix follow the outline of the water", () => {
    for (const key of keys) {
      if (hazeMixOf(key) === undefined) continue;
      const body = HAZE_LOOKS[key].glsl.split("vec3 atmLayerLook(")[1]!;
      const code = body.replace(/\/\/.*$/gm, "");
      expect(code.match(/\bland\b/g), key).toHaveLength(1);
    }
  });

  // WHY: the clean haze alone was too strong. In a mix it only fills the gaps.
  it("has a weaker clean haze in every mix than alone", () => {
    for (const key of keys) {
      const mix = hazeMixOf(key);
      if (mix === undefined) continue;
      expect(mix.thinShare * HAZE_LOOKS[key].air.densityPerM, key).toBeLessThan(
        HAZE_LOOKS.a.air.densityPerM,
      );
    }
  });
});
