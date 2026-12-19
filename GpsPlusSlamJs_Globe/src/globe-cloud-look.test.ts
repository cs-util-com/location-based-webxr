/**
 * The far clouds' look.
 *
 * Why this test matters: four versions of the far clouds are compared by
 * link, and the comparison only means something if version A is exactly the
 * look of every page that names none, and if C and D differ from it by what
 * they say: a shading that follows the sun (none on an even cloud sheet, the
 * other way round when the sun changes sides) and a haze cut that leaves
 * every real cloud as dense as it was. The shader has the same formulas;
 * the last block holds the two copies together on their constants.
 */
import * as THREE from "three";
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  CLOUD_SUN_SHADE,
  GLOBE_CLOUD_LOOKS,
  GLOBE_CLOUD_LOOK_GLSL,
  applyCloudLook,
  cloudHazeCut,
  cloudLookId,
  cloudSunSide,
  cloudSunTint,
  sunwardPoint,
} from "./globe-cloud-look.js";
import { createGlobeSurfaceUniforms } from "./globe-surface-material.js";

const uniforms = () =>
  createGlobeSurfaceUniforms({
    night: new THREE.Texture(),
    clouds: new THREE.Texture(),
  });

/** The four numbers and the vector a look sets, as plain values. */
const lookOf = (u: ReturnType<typeof uniforms>) => ({
  cloudRelief: u.uCloudRelief.value,
  shade: u.uCloudSunShade.value,
  reachKm: u.uCloudSunKm.value.toArray(),
  haze: u.uCloudHaze.value,
  seaBlue: u.uSeaBlue.value,
});

const unit = fc.double({ min: 0, max: 1, noNaN: true });

describe("cloudLookId", () => {
  it("picks a version by its letter, and A for anything else", () => {
    for (const id of ["A", "B", "C", "D"] as const) {
      expect(cloudLookId(id)).toBe(id);
      expect(cloudLookId(id.toLowerCase())).toBe(id);
    }
    for (const other of [null, undefined, "", "E", "AB", "1", "toString"]) {
      expect(cloudLookId(other)).toBe("A");
    }
  });
});

describe("applyCloudLook", () => {
  // Why: every page but the lab never names a look, so the surface's own
  // defaults ARE version A; a default that drifted from A would change the
  // app while the links still said "as today".
  it("leaves the surface's defaults as they are for A, every new term at 0", () => {
    const u = uniforms();
    const before = lookOf(u);
    applyCloudLook(u, GLOBE_CLOUD_LOOKS.A);
    expect(lookOf(u)).toEqual(before);
    expect(before).toMatchObject({
      cloudRelief: 0,
      shade: 0,
      haze: 0,
      seaBlue: 0,
    });
  });

  it("turns on only what each version says", () => {
    const { A, B, C, D } = GLOBE_CLOUD_LOOKS;
    expect(B).toEqual({ ...A, cloudRelief: 1 });
    expect(C).toEqual({ ...A, cloudSunShade: C.cloudSunShade });
    expect(C.cloudSunShade).toBeGreaterThan(0);
    expect([C.cloudSunNearKm, C.cloudSunFarKm]).toEqual([16, 45]);
    expect(D).toEqual({ ...C, cloudHaze: D.cloudHaze, seaBlue: D.seaBlue });
    expect(D.cloudHaze).toBeGreaterThan(0);
    expect(D.seaBlue).toBeGreaterThan(0);
    const u = uniforms();
    applyCloudLook(u, D);
    expect(lookOf(u)).toEqual({
      cloudRelief: 0,
      shade: D.cloudSunShade,
      reachKm: [16, 45],
      haze: D.cloudHaze,
      seaBlue: D.seaBlue,
    });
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
