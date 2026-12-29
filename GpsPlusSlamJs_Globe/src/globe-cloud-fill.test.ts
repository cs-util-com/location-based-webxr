import * as THREE from "three";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  CLOUD_SOFT_LIGHT,
  cloudSoftFill,
  cloudSoftLit,
} from "gps-plus-slam-app-framework/visualization/atmosphere/cloud-soft-light";
import { CLOUD_LAYER } from "gps-plus-slam-app-framework/visualization/atmosphere/cloud-layer";

import { cloudDip, cloudFill } from "./globe-cloud-fill.js";
import { ZENITH_MU, ZENITH_TABLE } from "./globe-cloud-shell-light.js";
import { aloftShare, sunThroughAir } from "./globe-sun-air.js";
import { GLOBE_SURFACE_TUNING } from "./globe-surface-material.js";
import { skyLevel } from "./sky-level.js";

const SCALE = 1000;
const sine = (deg: number) => Math.sin(THREE.MathUtils.degToRad(deg));
const luminance = (c: readonly number[]) =>
  0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;

/** The real zenith's light on a cloud, as the spherical volume reads it. */
function zenith(mu: number): [number, number, number] {
  const { from, to, entries } = ZENITH_MU;
  const x = THREE.MathUtils.clamp((mu - from) / (to - from), 0, 1);
  const at = x * (entries - 1);
  const k = Math.min(Math.floor(at), entries - 2);
  const mixed = [0, 1, 2].map(
    (i) =>
      CLOUD_LAYER.skyAmbient *
      THREE.MathUtils.lerp(
        ZENITH_TABLE[k]![i]!,
        ZENITH_TABLE[k + 1]![i]!,
        at - k,
      ),
  );
  return [mixed[0]!, mixed[1]!, mixed[2]!];
}

/** Level land of `albedo`: the sun, its fill and the app's own light. */
function land(mu: number, albedo: number, ambient: number): number {
  const { skyShare } = GLOBE_SURFACE_TUNING;
  const direct =
    (1 - skyShare) * Math.max(0, mu) * luminance(sunThroughAir(mu));
  const light = direct + skyShare * skyLevel(mu) + ambient;
  return (SCALE * albedo * light) / Math.PI;
}

/** A cloud's crown and its underside at rest, without any sun on it. */
function cloud(mu: number, least: number) {
  const lit = (hollow: number) =>
    cloudSoftLit({
      sun: [0, 0, 0],
      sky: cloudSoftFill(zenith(mu), least),
      side: 50,
      column: 50,
      sunY: mu,
      cosToSun: 0,
      hollow,
    });
  return {
    crown: luminance(lit(0).over),
    foot: luminance(lit(CLOUD_SOFT_LIGHT.hollowRest).under),
  };
}

describe("the clouds' fill at a low sun", () => {
  // Why this test matters: the land is lit by a floor that holds at dusk, the
  // clouds were lit by the real zenith, about thirty times less. They stood
  // over bright land as dark blue holes. At any low sun, with or without the
  // app's own light on the land, a cloud in shade is at least as bright as
  // open land (0.3) in shade while the sun is up, its underside too, and as
  // dark land (0.075) once it is down.
  it("keeps every side of a cloud as bright as the land under it", () => {
    fc.assert(
      fc.property(
        fc.double({ min: -5, max: 8, noNaN: true }),
        fc.double({ min: 0, max: 0.2, noNaN: true }),
        (deg, ambient) => {
          const mu = sine(deg);
          const { crown, foot } = cloud(mu, SCALE * cloudFill(mu, ambient, 1));
          const albedo = mu >= 0 ? 0.3 : 0.075;
          expect(crown).toBeGreaterThanOrEqual(land(mu, albedo, ambient));
          const shaded = land(Math.min(mu, 0), albedo, ambient);
          expect(foot).toBeGreaterThanOrEqual(shaded);
        },
      ),
    );
    // Without it: the fault.
    expect(cloud(0, 0).crown).toBeLessThan(0.2 * land(0, 0.3, 0));
  });

  // Why this test matters: the day's clouds were judged as they are.
  it("changes nothing from a 20 degree sun up, and fades with the night", () => {
    for (const deg of [20, 45, 90]) {
      expect(cloudFill(sine(deg), 0.2, 1)).toBe(0);
      expect(cloudDip(sine(deg))).toBe(0);
    }
    expect(cloudFill(sine(-6), 0, 1)).toBe(0);
    expect(cloudDip(sine(0))).toBeCloseTo(0.03);
  });

  // Why this test matters: after sunset the land is near black. Lit as open
  // land, the clouds were by far the brightest thing in the view.
  it("dims the clouds faster than the land once the sun is down", () => {
    const overLand = (deg: number) =>
      cloudFill(sine(deg), 0.2, 1) / land(sine(deg), 0.3, 0.2);
    let last = overLand(0);
    for (let deg = -0.5; deg >= -4; deg -= 0.5) {
      expect(overLand(deg)).toBeLessThan(last);
      last = overLand(deg);
    }
    expect(last).toBeCloseTo(overLand(0) / 4, 6);
    expect(overLand(-5)).toBeCloseTo(last, 6);
  });

  // Why this test matters: from the street the clouds stand before the bright
  // evening sky. With the land's light on them a sunset's dark clouds were pale
  // ones. Only a camera in the air, that sees them over the land, needs it.
  it("leaves the clouds of a sunset dark for a camera on the street", () => {
    for (const km of [0, 0.002, 1.5]) {
      expect(cloudFill(0, 0.2, aloftShare(km))).toBe(0);
    }
    const whole = cloudFill(0, 0.2, 1);
    expect(cloudFill(0, 0.2, aloftShare(8))).toBe(whole);
    const between = cloudFill(0, 0.2, aloftShare(4));
    expect(between).toBeGreaterThan(0.3 * whole);
    expect(between).toBeLessThan(whole);
  });

  it("refuses what is not a light", () => {
    expect(() => cloudFill(0, 0, 1.1)).toThrow(RangeError);
    expect(() => cloudFill(0, 0, Number.NaN)).toThrow(RangeError);
    expect(() => cloudFill(0, -1, 1)).toThrow(RangeError);
    expect(() => cloudFill(0, Number.NaN, 1)).toThrow(RangeError);
    expect(() => cloudFill(Number.NaN, 0, 1)).toThrow(RangeError);
  });
});
