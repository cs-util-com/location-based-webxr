/**
 * The far clouds' look.
 *
 * Why this test matters: the globe has one far-cloud look, a shading that
 * follows the sun (none on an even cloud sheet, the other way round when
 * the sun changes sides) and a haze cut that leaves every real cloud as
 * dense as it was, over a bluer sea. Every page draws it with no link
 * parameter, so the surface's starting values ARE the look: a default that
 * drifted would change the app with nothing in a link to show it. The
 * shader has the same formulas; the last block holds the two copies
 * together on their constants.
 */
import * as THREE from "three";
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { glslFloat } from "gps-plus-slam-app-framework/utils/glsl-float";
import {
  EARTH_ATMOSPHERE,
  transmittanceToTop,
} from "gps-plus-slam-app-framework/visualization/atmosphere/atmosphere-model";
import {
  cloudSoftScatter,
  cloudSoftSunShare,
} from "gps-plus-slam-app-framework/visualization/atmosphere/cloud-soft-light";

import {
  CLOUD_LOW_SUN,
  CLOUD_SUN_SHADE,
  GLOBE_CLOUD_LOOK,
  GLOBE_CLOUD_LOOK_GLSL,
  cloudHazeCut,
  cloudLowSunAlpha,
  cloudLowSunLift,
  cloudLowSunShare,
  cloudSunSide,
  cloudSunTint,
  sunwardPoint,
} from "./globe-cloud-look.js";
import {
  GLOBE_CLOUD_GLSL,
  createGlobeSurfaceUniforms,
} from "./globe-surface-material.js";

const uniforms = () =>
  createGlobeSurfaceUniforms({
    night: new THREE.Texture(),
    clouds: new THREE.Texture(),
  });

const unit = fc.double({ min: 0, max: 1, noNaN: true });

describe("the starting look", () => {
  // Why: no page names the look, so these are the values every page draws
  // with: the shading strong enough to give the clouds a sunny side, read
  // along the ground at a cloud edge's scale, the haze cut just over the
  // map's grey floor on the sea, and the sea a little bluer (the sidecar
  // says what each does to the picture).
  it("starts the surface at the shading toward the sun, the haze cut and the bluer sea", () => {
    const u = uniforms();
    expect({
      shade: u.uCloudSunShade.value,
      reachKm: u.uCloudSunKm.value.toArray(),
      haze: u.uCloudHaze.value,
      seaBlue: u.uSeaBlue.value,
    }).toEqual({ shade: 8, reachKm: [16, 45], haze: 0.12, seaBlue: 1 });
    expect(GLOBE_CLOUD_LOOK).toEqual({
      cloudSunShade: 8,
      cloudSunNearKm: 16,
      cloudSunFarKm: 45,
      cloudHaze: 0.12,
      seaBlue: 1,
    });
    expect(Object.isFrozen(GLOBE_CLOUD_LOOK)).toBe(true);
  });

  // Why: the lab changes these uniforms live; a shared Vector2 or object
  // would leak one surface's tuning into another globe on the page.
  it("gives each surface its own uniforms, so one page's tuning stays its own", () => {
    const a = uniforms();
    const b = uniforms();
    a.uCloudSunKm.value.set(1, 2);
    a.uCloudSunShade.value = 0;
    expect(b.uCloudSunKm.value.toArray()).toEqual([16, 45]);
    expect(b.uCloudSunShade.value).toBe(8);
  });
});

describe("the shading toward the sun", () => {
  it("is nothing where the map is even, at any strength", () => {
    fc.assert(
      fc.property(unit, fc.double({ min: 0, max: 20, noNaN: true }), (c, k) => {
        expect(cloudSunSide({ here: c, near: c, far: c }, k)).toBeCloseTo(0);
        expect(cloudSunTint(0)).toEqual([1, 1, 1]);
      }),
    );
  });

  // Why: the sun on the other side swaps which neighbours are read. On an
  // even slope the two readings mirror about the point, so the shading must
  // turn over, not merely weaken.
  it("changes sign when the sun changes sides of a slope", () => {
    fc.assert(
      fc.property(
        fc.double({ min: 0.3, max: 0.7, noNaN: true }),
        fc.double({ min: 0.0005, max: 0.006, noNaN: true }),
        fc.double({ min: 0.1, max: 20, noNaN: true }),
        (here, perKm, k) => {
          const up = { near: here + 16 * perKm, far: here + 45 * perKm };
          const down = { near: here - 16 * perKm, far: here - 45 * perKm };
          const shaded = cloudSunSide({ here, ...up }, k);
          const lit = cloudSunSide({ here, ...down }, k);
          expect(shaded).toBeLessThan(0);
          expect(lit).toBeGreaterThan(0);
          expect(lit).toBeCloseTo(-shaded, 10);
        },
      ),
    );
  });

  it("darkens the side away from the sun toward blue-grey and brightens the sun's side, within bounds", () => {
    fc.assert(
      fc.property(fc.double({ min: -1, max: 1, noNaN: true }), (side) => {
        const [r, g, b] = cloudSunTint(side);
        for (const x of [r, g, b]) {
          expect(x).toBeLessThanOrEqual(1 + CLOUD_SUN_SHADE.lift + 1e-12);
          expect(x).toBeGreaterThanOrEqual(CLOUD_SUN_SHADE.dark[0] - 1e-12);
        }
        // Blue-grey on the shaded side, neutral on the sunny one.
        const blueOverRed =
          Math.max(0, -side) *
          (CLOUD_SUN_SHADE.dark[2] - CLOUD_SUN_SHADE.dark[0]);
        expect(b - r).toBeCloseTo(blueOverRed, 12);
      }),
    );
  });

  // Why: the two readings must lie toward the sun at a distance on the
  // ground, not on the screen (that is what keeps the strength the same at
  // every zoom), on either side of the date line and near a pole.
  it("reads the map the asked distance along the ground toward the sun", () => {
    const at = (lat: number, lng: number) => {
      const [a, o] = [(lat * Math.PI) / 180, (lng * Math.PI) / 180];
      return new THREE.Vector3(
        Math.cos(a) * Math.cos(o),
        Math.cos(a) * Math.sin(o),
        Math.sin(a),
      );
    };
    fc.assert(
      fc.property(
        fc.double({ min: -85, max: 85, noNaN: true }),
        fc.double({ min: -180, max: 180, noNaN: true }),
        fc.double({ min: -180, max: 180, noNaN: true }),
        fc.constantFrom(16, 45, 150),
        (lat, lng, sunLng, km) => {
          const here = at(lat, lng);
          const sun = at(10, sunLng);
          const apart = here.angleTo(sun);
          fc.pre(apart > 0.1 && apart < Math.PI - 0.1);
          const there = sunwardPoint(here, sun, km);
          expect(there.length()).toBeCloseTo(1, 12);
          expect(there.angleTo(here) * 6371).toBeCloseTo(km, 1);
          expect(apart - there.angleTo(sun)).toBeCloseTo(km / 6371, 5);
        },
      ),
    );
  });
});

describe("cloudHazeCut", () => {
  // Why: a cut that thinned every cloud would make the thin ones more
  // see-through than today. Only what lies under the haze level may go.
  it("keeps every cloud at or above the haze level as it is, and only takes below it", () => {
    fc.assert(
      fc.property(
        unit,
        fc.double({ min: 0.01, max: 0.5, noNaN: true }),
        (c, haze) => {
          const cut = cloudHazeCut(c, haze);
          expect(cut).toBeLessThanOrEqual(c);
          expect(cut).toBeGreaterThanOrEqual(0);
          // From the level up, unchanged.
          expect(cloudHazeCut(Math.max(c, haze), haze)).toBe(Math.max(c, haze));
        },
      ),
    );
    expect(cloudHazeCut(0.02, 0.14)).toBeLessThan(0.002);
  });

  it("rises with the cloud, so no ring shows round it, and is off at 0", () => {
    fc.assert(
      fc.property(unit, unit, unit, (a, b, haze) => {
        const [low, high] = a < b ? [a, b] : [b, a];
        expect(cloudHazeCut(low, haze)).toBeLessThanOrEqual(
          cloudHazeCut(high, haze) + 1e-12,
        );
        expect(cloudHazeCut(a, 0)).toBe(a);
      }),
    );
  });
});

describe("the shader's copy", () => {
  it("holds the same constants and does no reading with the shading off", () => {
    const fixed = (n: number) =>
      Number.isInteger(n) ? n.toFixed(1) : String(n);
    const glsl = GLOBE_CLOUD_LOOK_GLSL;
    expect(glsl).toContain(
      `vec3( ${CLOUD_SUN_SHADE.dark.map(fixed).join(", ")} )`,
    );
    expect(glsl).toContain(`1.0 + ${fixed(CLOUD_SUN_SHADE.lift)} * side`);
    expect(glsl).toContain(`uCloudSunKm / ${fixed(CLOUD_SUN_SHADE.earthKm)}`);
    // The two extra readings stand behind the switch.
    const guard = glsl.indexOf("if ( uCloudSunShade <= 0.0");
    expect(guard).toBeGreaterThan(-1);
    expect(guard).toBeLessThan(glsl.indexOf("globeCloudSunward( n +"));
  });
});

describe("the low sun's lift", () => {
  // Why: it stands for the light of the volume that takes the clouds over, by
  // a fit of the clear air over them. Were the fit off, or the framework's
  // light changed under it, the clouds would jump at the hand-over again, in
  // brightness or in colour.
  it("is the soft light over the flat one, through the clear air above the clouds", () => {
    const r = EARTH_ATMOSPHERE.groundRadiusKm + 3;
    for (const sunUp of [0.05, 0.1, 0.16, 0.25]) {
      const air = transmittanceToTop(r, sunUp, { visibilityKm: 60 });
      const lift = cloudLowSunLift(sunUp);
      for (const c of [0, 1, 2] as const) {
        const exact =
          (CLOUD_LOW_SUN.meanLight * cloudSoftSunShare(sunUp) * air[c]) / sunUp;
        expect(lift[c] / Math.max(1, exact)).toBeGreaterThan(0.9);
        expect(lift[c] / Math.max(1, exact)).toBeLessThan(1.1);
      }
    }
    // The mean lies between a crown in the open and a deep, shaded hollow.
    expect(CLOUD_LOW_SUN.meanLight).toBeLessThan(cloudSoftScatter(0, 0, 0));
    expect(CLOUD_LOW_SUN.meanLight).toBeGreaterThan(cloudSoftScatter(8, 0, 1));
  });

  // Why: the picture from orbit is the map's own and liked as it is; only a
  // low sun needs the lift.
  it("is none for a high sun and at night, and never darkens", () => {
    expect(cloudLowSunLift(0.7)).toEqual([1, 1, 1]);
    expect(cloudLowSunLift(-0.1)).toEqual([1, 1, 1]);
    fc.assert(
      fc.property(fc.double({ min: -1, max: 1, noNaN: true }), (sunUp) => {
        for (const v of cloudLowSunLift(sunUp)) {
          expect(v).toBeGreaterThanOrEqual(1);
          expect(v).toBeLessThan(8);
        }
      }),
    );
  });

  // Why: the clear sky and a closed cover must stay what the map says; only a
  // thin cloud in a low sun counts for more, or the clouds dim where the
  // shell takes them from the ground's paint.
  it("raises a thin cloud's alpha with the lift, and no other", () => {
    for (const lift of [1, 2, 4]) {
      expect(cloudLowSunAlpha(0, lift)).toBe(0);
      expect(cloudLowSunAlpha(1, lift)).toBe(1);
    }
    expect(cloudLowSunAlpha(0.3, 1)).toBe(0.3);
    expect(cloudLowSunAlpha(0.3, 2)).toBeGreaterThan(0.4);
    expect(cloudLowSunAlpha(0.3, 4)).toBeGreaterThan(cloudLowSunAlpha(0.3, 2));
    expect(cloudLowSunAlpha(0.3, 4)).toBeLessThan(0.6);
    expect(GLOBE_CLOUD_LOOK_GLSL).toContain(
      `1.0 + ${glslFloat(CLOUD_LOW_SUN.shellAlpha)} * ( 1.0 - 1.0 / globeCloudLowSun( sunUp ).r )`,
    );
  });

  // Why: the change must be over before the volume draws its first cloud, and
  // come in slowly above it, with no step at either end.
  it("comes in between 3,000 km and the volume's first share, without a step", () => {
    expect(cloudLowSunShare(3000, 1050)).toBe(0);
    expect(cloudLowSunShare(20_000, 1050)).toBe(0);
    expect(cloudLowSunShare(1050, 1050)).toBe(1);
    expect(cloudLowSunShare(5, 1050)).toBe(1);
    let last = 1;
    for (let km = 1050; km <= 3000; km += 10) {
      const share = cloudLowSunShare(km, 1050);
      expect(share).toBeLessThanOrEqual(last);
      expect(last - share).toBeLessThan(0.02);
      last = share;
    }
    expect(() => cloudLowSunShare(Number.NaN, 1050)).toThrow(RangeError);
    expect(() => cloudLowSunShare(1000, 0)).toThrow(RangeError);
  });

  it("is off until a page's clouds ask for it, and in the shader both readers share", () => {
    expect(uniforms().uCloudLowSun.value).toBe(0);
    expect(GLOBE_CLOUD_LOOK_GLSL).toContain(
      "return mix( vec3( 1.0 ), max( vec3( 1.0 ), level * air ), uCloudLowSun );",
    );
    for (const v of [...CLOUD_LOW_SUN.airDepth, CLOUD_LOW_SUN.meanLight]) {
      expect(GLOBE_CLOUD_LOOK_GLSL).toContain(glslFloat(v));
    }
    expect(GLOBE_CLOUD_GLSL).toContain(
      "* globeCloudLowSun( dot( globeN, uSunEcef ) )",
    );
  });
});
