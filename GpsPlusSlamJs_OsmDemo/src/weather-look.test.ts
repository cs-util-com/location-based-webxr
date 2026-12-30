/**
 * The mapping from one hour of weather to what the city's sky takes.
 *
 * WHY THESE TESTS MATTER. The mapping is the only place a number from the
 * service becomes a look: a cover that is not a share, a haze the light
 * dialog could never set, a wind that drifts the clouds the wrong way, or a
 * night that dims a sun already gone would all be silent on screen until
 * someone compared it with the sky outside.
 */

import type { WeatherHour } from "gps-plus-slam-app-framework/weather";
import { describe, expect, it } from "vitest";

import { CLOUD_WIND_KM_PER_S } from "./atmosphere-rig.js";
import { LIGHT_SETTING_RANGES } from "./light-settings.js";
import { directSunShare, WEATHER_LIGHT, weatherLook } from "./weather-look.js";

const DEG = Math.PI / 180;
const HOUR: WeatherHour = {
  atMs: 0,
  origin: { service: "bright-sky", fetchedAtMs: 0, kind: "forecast" },
};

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

  // Why this test matters: a clear hour leaves the sun whole; a wind from
  // the west moves the clouds east.
  it("maps a clear hour", () => {
    const look = weatherLook({
      ...HOUR,
      cloudCover: 0,
      visibilityM: 50_000,
      windGround: { speedMs: 5, fromDeg: 270 },
    });
    expect(look.cloudCover).toBe(0);
    expect(look.visibilityKm).toBe(50);
    expect(look.diffuseShare).toBe(WEATHER_LIGHT.clearDiffuseShare);
    // The offset moves toward the west (-x), so the clouds go east.
    expect(windOf(look).along[0]).toBeCloseTo(-1, 12);
    expect(windOf(look).along[1]).toBeCloseTo(0, 12);
  });

  // Why this test matters: the wind at the ground is slower than the one
  // the clouds ride on, so only its direction is taken; the speed is the
  // sky's usual one, whatever the ground wind.
  it("turns the drift with the wind and keeps the usual speed", () => {
    for (const speedMs of [1, 12, 90]) {
      const look = weatherLook({
        ...HOUR,
        windGround: { speedMs, fromDeg: 45 },
      });
      // North is -z in the scene: from the north-east is (+x, -z).
      expect(windOf(look).along[0]).toBeCloseTo(Math.SQRT1_2, 12);
      expect(windOf(look).along[1]).toBeCloseTo(-Math.SQRT1_2, 12);
      expect(windOf(look).kmPerS).toBe(Math.abs(CLOUD_WIND_KM_PER_S));
    }
  });

  // Why this test matters: a vane in still air points anywhere.
  it("keeps the usual drift in still air", () => {
    const look = weatherLook({
      ...HOUR,
      windGround: { speedMs: 0.9, fromDeg: 45 },
    });
    expect(look.wind).toBeUndefined();
  });

  // Why this test matters: a closed deck in fog; the haze must stay inside
  // the range the light dialog draws, and the cover may reach 1.
  it("maps a closed deck and clamps the visibility to the dialog's range", () => {
    const { min, max } = LIGHT_SETTING_RANGES.hazeVisibilityKm;
    const look = weatherLook({ ...HOUR, cloudCover: 1, visibilityM: 800 });
    expect(look.cloudCover).toBe(1);
    expect(look.visibilityKm).toBe(min);
    expect(look.diffuseShare).toBe(1);
    expect(weatherLook({ ...HOUR, visibilityM: 200_000 }).visibilityKm).toBe(
      max,
    );
  });

  // Why this test matters: a sky full of thin high cloud still has its sun
  // and shadows; the same share of low cloud has none.
  it("lets the sun through high cloud, and none through low or middle cloud", () => {
    const share = (low: number, mid: number, high: number) =>
      weatherLook({
        ...HOUR,
        cloudCover: 1,
        cloudLayers: { low, mid, high },
      }).diffuseShare!;
    expect(share(1, 0, 0)).toBe(1);
    expect(share(0, 1, 0)).toBe(1);
    expect(
      directSunShare({ diffuseShare: share(0, 0, 1) }, 30 * DEG),
    ).toBeCloseTo(1 - 1 / 9, 12);
    // Two half layers overlap at random: three quarters of the sky.
    expect(
      directSunShare({ diffuseShare: share(0.5, 0.5, 0) }, 30 * DEG),
    ).toBeCloseTo(1 - 0.75 ** 2, 12);
  });
});

describe("directSunShare", () => {
  /** What an hour of this cover leaves of the sun. */
  const underCover = (cloudCover: number, elevationDeg: number) =>
    directSunShare(weatherLook({ ...HOUR, cloudCover }), elevationDeg * DEG);

  // Why this test matters: a clear sky keeps today's sun whole, a low sun
  // as well, or every clear evening would come out grey.
  it("keeps the sun whole under a clear sky at every height", () => {
    for (const elevationDeg of [1, 3, 10, 30, 60]) {
      expect(underCover(0, elevationDeg)).toBe(1);
    }
  });

  // Why this test matters: under a closed deck there is no direct sun, also
  // at dusk, where a full sun with sharp cloud shadows looked sunnier than
  // the hour before.
  it("takes the direct sun away under a closed deck, a low sun's too", () => {
    for (const elevationDeg of [1, 3, 10, 30, 60]) {
      expect(underCover(1, elevationDeg)).toBe(0);
    }
  });

  // Why this test matters: the curve itself, 1 - cover squared: a few
  // clouds take little, and more cloud never gives more sun.
  it("falls with the square of the cover", () => {
    expect(underCover(0.25, 30)).toBeCloseTo(0.9375, 12);
    expect(underCover(0.5, 30)).toBeCloseTo(0.75, 12);
    expect(underCover(0.9, 3)).toBeCloseTo(0.19, 12);
    let before = 1;
    for (let i = 1; i <= 20; i++) {
      const now = underCover(i / 20, 30);
      expect(now).toBeLessThan(before);
      before = now;
    }
  });

  // Why this test matters: the measured sunshine knows whether the clouds
  // stood before the sun. Near the horizon its instrument reads 0 under a
  // clear sky too, so there the cover decides.
  it("lets the sunshine decide by day and the cover at a low sun", () => {
    const look = weatherLook({ ...HOUR, cloudCover: 0, sunshineShare: 0.2 });
    expect(directSunShare(look, 10 * DEG)).toBeCloseTo(0.2, 12);
    expect(directSunShare(look, 40 * DEG)).toBeCloseTo(0.2, 12);
    expect(directSunShare(look, 9.9 * DEG)).toBe(1);
    const sunny = weatherLook({ ...HOUR, cloudCover: 1, sunshineShare: 1 });
    expect(directSunShare(sunny, 40 * DEG)).toBe(1);
    expect(directSunShare(sunny, 3 * DEG)).toBe(0);
  });

  // Why this test matters: at night there is no sun to soften, and an hour
  // that knows neither cover nor sunshine says nothing about it.
  it("changes nothing at night or without a reading", () => {
    expect(underCover(1, -5)).toBe(1);
    expect(underCover(1, 0)).toBe(1);
    expect(directSunShare({}, 30 * DEG)).toBe(1);
    expect(directSunShare(null, 30 * DEG)).toBe(1);
    expect(directSunShare({ sunshineShare: 0 }, 3 * DEG)).toBe(1);
  });
});
