import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { autoExposure } from "gps-plus-slam-app-framework/visualization/atmosphere/atmosphere-exposure";
import { skyIlluminanceCpu } from "gps-plus-slam-app-framework/visualization/atmosphere/atmosphere-fallback";
import { sunLight } from "gps-plus-slam-app-framework/visualization/atmosphere/atmosphere-model";

import { GLOBE_SKY_HAND_OVER } from "./globe-sky-hand-over.js";
import {
  levelGroundLight,
  LOW_SUN,
  lowSunAdaptationShare,
  lowSunShare,
  SUN_AIR,
  SUN_AIR_GLSL,
  sunThroughAir,
} from "./globe-sun-air.js";
import {
  createGlobeSurfaceUniforms,
  patchGlobeSurfaceShader,
} from "./globe-surface-material.js";
import { skyLevel } from "./sky-level.js";

const AIR = { visibilityKm: 60, observerAltitudeKm: 0 };
const sine = (deg: number) => Math.sin(THREE.MathUtils.degToRad(deg));
const luminance = (c: readonly number[]) =>
  0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;

/** The framework's sun at the ground, each channel over its value at 20°. */
function sunOver20(deg: number): number[] {
  const at = (d: number) => {
    const { colour, intensity } = sunLight(sine(d), AIR);
    return colour.map((c) => c * intensity);
  };
  const high = at(20);
  return at(deg).map((c, i) => c / high[i]!);
}

describe("the sun through the air", () => {
  // Why this test matters: the day's pictures were judged with a sun the air
  // does not dim. From 20 degrees up not a pixel may change.
  it("leaves the sun as it is from 20 degrees up", () => {
    for (const deg of [20, 22, 40, 90]) {
      expect(sunThroughAir(sine(deg))).toEqual([1, 1, 1]);
      expect(lowSunShare(sine(deg))).toBe(0);
    }
  });

  // Why this test matters: the short formula runs per pixel in place of the
  // framework's integral through the air. If it strays, hills at sunset get
  // another colour than the city and the sky beside them.
  it("follows the framework's sun at the ground below that", () => {
    for (let deg = 1; deg < 20; deg += 1) {
      const real = sunOver20(deg);
      sunThroughAir(sine(deg)).forEach((c, i) => {
        expect(Math.abs(c - real[i]!), `${deg}°, ${i}`).toBeLessThan(0.03);
      });
    }
  });

  // Why this test matters: a slope can face a sun that has set. Without the
  // horizon in the formula hills stayed white after sunset.
  it("is gone once the sun has set, and never grows on the way down", () => {
    expect(sunThroughAir(sine(-0.5))).toEqual([0, 0, 0]);
    expect(sunThroughAir(-1)).toEqual([0, 0, 0]);
    let last = [1, 1, 1];
    for (let deg = 25; deg >= -3; deg -= 0.1) {
      const now = sunThroughAir(sine(deg));
      now.forEach((c, i) => expect(c).toBeLessThanOrEqual(last[i]!));
      last = now;
    }
  });

  // Why this test matters: the exposure climbs as the light falls (over a
  // hundredfold at sunset), and a slope that faces the sun loses none of it
  // to the angle. Times each other they drew white streaks on every hill.
  // Bright open land (an albedo of 0.3) must stay under 0.8, where three's
  // neutral tone curve (its knee and offset) starts to turn colours white:
  // each channel from the air, the brightness near the ground, where the
  // street's stronger camera counts.
  it("keeps a slope that faces a low sun from turning white", () => {
    const direct = 0.8;
    for (const deg of [-3, -2, -1, 0, 1, 2, 3, 5, 7, 10, 15, 20]) {
      const mu = sine(deg);
      const { colour, intensity } = sunLight(mu, AIR);
      const light =
        skyIlluminanceCpu(mu, AIR) +
        luminance(colour) * intensity * Math.max(0, mu);
      const slope = (adaptation: number | undefined) => {
        const bare = (0.3 * autoExposure(light, adaptation) * direct) / Math.PI;
        return { bare, rgb: sunThroughAir(mu).map((c) => c * bare) };
      };
      const street = slope(undefined);
      const fromAir = slope(GLOBE_SKY_HAND_OVER.exposureAdaptation);
      expect(luminance(street.rgb), `${deg}°, street`).toBeLessThan(0.8);
      expect(Math.max(...fromAir.rgb), `${deg}°, air`).toBeLessThan(0.8);
      // Without the air, the fault: from 3 degrees down four times too bright.
      expect(street.bare).toBeGreaterThan(deg <= 3 ? 3 : 0);
    }
  });

  it("refuses a sun height that is not a number", () => {
    expect(() => sunThroughAir(Number.NaN)).toThrow(RangeError);
    expect(() => lowSunShare(Number.NaN)).toThrow(RangeError);
  });
});

describe("the camera's adaptation at a low sun", () => {
  // Why this test matters: near the ground the page's evening was tuned with
  // the framework's camera, and by day the pictures must stay. Only the view
  // from the air at a low sun takes the calmer camera, without a jump.
  it("changes only the view from the air at a low sun", () => {
    expect(lowSunAdaptationShare(sine(2), LOW_SUN.groundKm)).toBe(0);
    expect(lowSunAdaptationShare(sine(20), 60)).toBe(0);
    expect(lowSunAdaptationShare(sine(2), LOW_SUN.airKm)).toBe(1);
    let last = 0;
    for (let km = 0.5; km < 20; km *= 1.05) {
      const share = lowSunAdaptationShare(sine(2), km);
      expect(share - last).toBeGreaterThanOrEqual(0);
      expect(share - last).toBeLessThan(0.05);
      last = share;
    }
  });
});

describe("the light of level ground", () => {
  const SKY = { share: 0.2, floor: 0.5 };

  // Why this test matters: a page lights its own ground by this number. The
  // sky's fill is compiled for the relief: until the relief is drawn the
  // globe's own tiles have none. Counted all the same, a city on a globe whose
  // land was still loading lay there as a bright square after sunset.
  it("has the sky's fill only as far as the relief is drawn", () => {
    const sunset = sine(-1);
    expect(levelGroundLight(sunset, { ...SKY, carrier: 0 })).toEqual([0, 0, 0]);
    const whole = levelGroundLight(sunset, { ...SKY, carrier: 1 });
    expect(whole[0]).toBeCloseTo(0.2 * skyLevel(sunset, 0.5), 9);
    let last = 0;
    for (let carrier = 0; carrier <= 1; carrier += 0.05) {
      const [now] = levelGroundLight(sunset, { ...SKY, carrier });
      expect(now).toBeGreaterThanOrEqual(last);
      last = now;
    }
  });

  it("is the sun's height by day, with the relief or without", () => {
    for (const carrier of [0, 0.4, 1]) {
      const light = levelGroundLight(sine(50), { ...SKY, carrier });
      light.forEach((c) => expect(c).toBeCloseTo(sine(50), 9));
    }
  });
});

describe("the sun through the air in the surface's shader", () => {
  // Why this test matters: the TypeScript and the shader are two texts. The
  // constants are baked, so the shader is pinned to them, and it must dim the
  // direct light and its highlight but not the sky's fill, which has a fall
  // of its own and is what the land is seen by after sunset.
  it("bakes the same numbers and dims the direct light alone", () => {
    for (const depth of SUN_AIR.depth) {
      expect(SUN_AIR_GLSL).toContain(String(depth));
    }
    const lib = THREE.ShaderLib.standard;
    const shader = {
      vertexShader: lib.vertexShader,
      fragmentShader: lib.fragmentShader,
      uniforms: {},
    } as THREE.WebGLProgramParametersWithUniforms;
    const uniforms = createGlobeSurfaceUniforms({
      night: new THREE.Texture(),
      clouds: new THREE.Texture(),
    });
    // Off until a view's air turns it on: the plain globe is as before.
    expect(uniforms.uSunAir.value).toBe(0);
    patchGlobeSurfaceShader(shader, uniforms, { band: true });
    const fs = shader.fragmentShader;
    const dimmed = fs.indexOf("reflectedLight.directDiffuse *= globeAir;");
    const fill = fs.indexOf("reflectedLight.indirectDiffuse += globeSkyShare");
    expect(fs).toContain("reflectedLight.directSpecular *= globeAir;");
    expect(dimmed).toBeGreaterThan(
      fs.indexOf("#include <lights_fragment_end>"),
    );
    expect(fill).toBeGreaterThan(dimmed);
  });
});
