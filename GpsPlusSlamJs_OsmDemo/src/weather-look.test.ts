/**
 * The mapping from one hour of weather to what the city's sky takes.
 *
 * WHY THESE TESTS MATTER. The mapping is the only place a number from the
 * service becomes a look: a cover that is not a share, a haze the light
 * dialog could never set, a wind that drifts the clouds the wrong way, or a
 * night that dims a sun already gone would all be silent on screen until
 * someone compared it with the sky outside.
 */

import { describe, expect, it } from "vitest";

import { LIGHT_SETTING_RANGES } from "./light-settings.js";
import type { WeatherHour } from "./open-meteo.js";
import { directSunShare, WEATHER_LIGHT, weatherLook } from "./weather-look.js";

const DEG = Math.PI / 180;
const HOUR = { atMs: 0 };

/** The look's wind, or a failed test when the mapping left it out. */
function windOf(look: ReturnType<typeof weatherLook>) {
  if (!look.wind) throw new Error("the look carries no wind");
  return look.wind;
}

describe("weatherLook", () => {
  // Why this test matters: an hour with nothing usable names nothing, so
  // the rig keeps today's value for each (its own test holds those).
  it("names nothing the hour lacks", () => {
    expect(weatherLook(HOUR)).toEqual({});
  });

  // Why this test matters: the clamp is the light dialog's own range; a
  // haze outside it was never looked at.
  it("clamps the visibility to the light dialog's range", () => {
    expect(WEATHER_LIGHT.visibilityKm).toEqual({
      min: LIGHT_SETTING_RANGES.hazeVisibilityKm.min,
      max: LIGHT_SETTING_RANGES.hazeVisibilityKm.max,
      step: LIGHT_SETTING_RANGES.hazeVisibilityKm.step,
    });
  });

  // Why this test matters: the visibility is the one value that rebuilds
  // every sky table; on the dialog's step, a timelapse through hours of
  // slightly different air rebuilds them only when the step changes.
  it("puts the visibility on the light dialog's step", () => {
    const { step } = WEATHER_LIGHT.visibilityKm;
    for (const visibilityM of [19_420, 28_480, 23_640]) {
      const km = weatherLook({ ...HOUR, visibilityM }).visibilityKm!;
      expect(Number.isInteger(km / step)).toBe(true);
      expect(Math.abs(km - visibilityM / 1000)).toBeLessThanOrEqual(step / 2);
    }
  });

  // Why this test matters: a clear hour, the service's own numbers.
  it("maps a clear hour", () => {
    const hour: WeatherHour = {
      ...HOUR,
      cloudCover: 0,
      visibilityM: 50_000,
      wind: { speedMs: 5, fromDeg: 270 },
      radiation: { directWm2: 600, diffuseWm2: 100 },
    };
    const look = weatherLook(hour);
    expect(look.cloudCover).toBe(0);
    expect(look.visibilityKm).toBe(50);
    expect(look.diffuseShare).toBeCloseTo(100 / 700, 12);
    // From the west: the offset moves toward the west (-x), so the clouds
    // on screen go east.
    expect(windOf(look).kmPerS).toBeCloseTo(0.005, 12);
    expect(windOf(look).along[0]).toBeCloseTo(-1, 12);
    expect(windOf(look).along[1]).toBeCloseTo(0, 12);
  });

  // Why this test matters: broken cloud, a wind from the north-east.
  it("maps a broken sky and turns the wind with its direction", () => {
    const look = weatherLook({
      ...HOUR,
      cloudCover: 0.6,
      wind: { speedMs: 12, fromDeg: 45 },
      radiation: { directWm2: 200, diffuseWm2: 200 },
    });
    expect(look.cloudCover).toBe(0.6);
    expect(look.diffuseShare).toBe(0.5);
    // North is -z in the scene: from the north-east is (+x, -z).
    expect(windOf(look).along[0]).toBeCloseTo(Math.SQRT1_2, 12);
    expect(windOf(look).along[1]).toBeCloseTo(-Math.SQRT1_2, 12);
    expect(windOf(look).kmPerS).toBeCloseTo(0.012, 12);
  });

  // Why this test matters: a closed deck in fog; the haze must stay inside
  // the range the light dialog draws, and the cover may reach 1.
  it("maps a closed deck and clamps the visibility to the dialog's range", () => {
    const { min, max } = LIGHT_SETTING_RANGES.hazeVisibilityKm;
    const look = weatherLook({
      ...HOUR,
      cloudCover: 1,
      visibilityM: 800,
      radiation: { directWm2: 0, diffuseWm2: 40 },
    });
    expect(look.cloudCover).toBe(1);
    expect(look.visibilityKm).toBe(min);
    expect(look.diffuseShare).toBe(1);
    expect(weatherLook({ ...HOUR, visibilityM: 200_000 }).visibilityKm).toBe(
      max,
    );
  });

  // Why this test matters: the hour's mean around sunrise can be a few
  // W/m² of noise; that says nothing about the sky.
  it("reads no light from an hour with almost no sun", () => {
    const look = weatherLook({
      ...HOUR,
      radiation: { directWm2: 0.3, diffuseWm2: 0.5 },
    });
    expect(look.diffuseShare).toBeUndefined();
  });

  // Why this test matters: a jet-stream wind would race the clouds across
  // the sky; the drift is held to a speed the eye still reads as wind.
  it("holds the drift to its top speed", () => {
    const look = weatherLook({ ...HOUR, wind: { speedMs: 90, fromDeg: 0 } });
    expect(windOf(look).kmPerS).toBeCloseTo(WEATHER_LIGHT.maxWindMs / 1000, 12);
  });
});

describe("directSunShare", () => {
  // Why this test matters: a clear sky keeps today's sun whole.
  it("keeps the sun whole at a clear sky's diffuse share and below", () => {
    expect(directSunShare(0.1, 30 * DEG)).toBe(1);
    expect(directSunShare(WEATHER_LIGHT.clearDiffuseShare, 30 * DEG)).toBe(1);
  });

  // Why this test matters: the service's direct light is measured on a
  // flat surface, so it shrinks with the sun's height even under a clear
  // sky; read against a fixed clear share, a clear evening would come out
  // dimmed and with faint cloud shadows. Clear-sky values near sunset:
  // about 70 direct and 40 diffuse at 10 degrees, 25 and 25 at 5 degrees.
  it("keeps a clear low sun whole", () => {
    expect(directSunShare(40 / 110, 10 * DEG)).toBe(1);
    expect(directSunShare(0.5, 5 * DEG)).toBe(1);
  });

  // Why this test matters: a grey evening is still grey; the low sun must
  // not switch the softening off when there is no direct light at all.
  it("still softens an overcast low sun", () => {
    expect(directSunShare(1, 5 * DEG)).toBe(0);
    const broken = directSunShare(0.8, 10 * DEG);
    expect(broken).toBeGreaterThan(0);
    expect(broken).toBeLessThan(1);
  });

  // Why this test matters: under a closed deck there is no direct sun.
  it("takes the direct sun away under a closed deck", () => {
    expect(directSunShare(1, 30 * DEG)).toBe(0);
    const half = directSunShare(0.6, 30 * DEG);
    expect(half).toBeGreaterThan(0);
    expect(half).toBeLessThan(1);
  });

  // Why this test matters: at night there is no sun to soften, and the
  // radiation says nothing (it is 0 either way).
  it("changes nothing at night or without a reading", () => {
    expect(directSunShare(1, -5 * DEG)).toBe(1);
    expect(directSunShare(1, 0)).toBe(1);
    expect(directSunShare(undefined, 30 * DEG)).toBe(1);
  });
});
