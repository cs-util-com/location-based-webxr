/**
 * One hour of weather (`open-meteo.ts`) as the city's sky takes it: the
 * cover, the haze's visibility, the clouds' drift and how much of the sun's
 * light comes from the sky. Pure: the rig (`atmosphere-rig.ts`) applies it
 * and keeps today's value for every field this leaves out.
 *
 * THE MAPPING, AND WHY EACH NUMBER IS WHAT IT IS, is in
 * `weather-look.ts.md`; the values are in {@link WEATHER_LIGHT}.
 *
 * @see weather-look.ts.md
 */

import type { WeatherHour } from "./open-meteo.js";

/** The mapping's knobs (the sidecar says why each is what it is). */
export const WEATHER_LIGHT = Object.freeze({
  /**
   * The diffuse share of a clear sky at a mid sun: at and below it the sun
   * is whole. Clear-sky diffuse fractions run 0.1 to 0.25 over most of the
   * day; 0.2 keeps a clear noon untouched.
   */
  clearDiffuseShare: 0.2,
  /**
   * A clear sky's diffuse light over its direct light on a surface facing
   * the sun (about 60 over 700 W/m² on a clear winter noon, 40 over 400
   * near sunset; the larger, so a clear evening stays whole). The
   * service's direct light is on a flat surface, the normal one times the
   * sine of the sun's height, so a clear sky's diffuse share at height e
   * is about k / (k + sin e): 0.37 at 10 degrees, 0.53 at 5. Above
   * `clearDiffuseShare` that is the clear share used.
   */
  clearDiffuseToNormal: 0.1,
  /**
   * Below this much light (direct plus diffuse, W/m²) the hour's reading
   * says nothing about the sky: the hourly mean around sunrise.
   */
  minLightWm2: 5,
  /**
   * The share of today's sun light kept when the sky's light is all
   * diffuse: a closed deck still lets the faces facing the sun read a
   * little brighter, and the city's shadows do not vanish whole.
   */
  sunFloor: 0.15,
  /**
   * The share of the sun light taken away that returns as even sky light
   * (an ambient term): about the mean cosine a lit face sees, so a grey
   * day is about as bright overall, only flat.
   */
  skyShare: 0.5,
  /** The fastest drift, m/s: a strong 850 hPa wind; above it the clouds race. */
  maxWindMs: 40,
  /**
   * The haze's visibility, km: the light dialog's own range and step. The
   * step matters: the visibility rebuilds every sky table, so a value on
   * the step changes only when the air changes by a step (the light
   * dialog's looks round the same way).
   */
  visibilityKm: Object.freeze({ min: 9, max: 60, step: 1 }),
});

/** What the sky takes from one hour; a field the hour lacked is absent. */
export interface WeatherLook {
  /** The share of the sky clouded, 0 to 1. */
  readonly cloudCover?: number;
  /** The haze's visibility, km, inside the light dialog's range. */
  readonly visibilityKm?: number;
  /**
   * The clouds' drift: the wind in km/s and the scene direction (x, z) the
   * cloud offset moves along, the unit vector toward where the wind comes
   * from (`SkyAtmosphere.advanceClouds`; the clouds move against it).
   */
  readonly wind?: {
    readonly kmPerS: number;
    readonly along: readonly [number, number];
  };
  /** diffuse / (direct + diffuse), 0 to 1. */
  readonly diffuseShare?: number;
}

/** The look of one hour of weather. */
export function weatherLook(hour: WeatherHour): WeatherLook {
  const { min, max, step } = WEATHER_LIGHT.visibilityKm;
  const look: {
    cloudCover?: number;
    visibilityKm?: number;
    wind?: NonNullable<WeatherLook["wind"]>;
    diffuseShare?: number;
  } = {};
  if (hour.cloudCover !== undefined) look.cloudCover = hour.cloudCover;
  if (hour.visibilityM !== undefined) {
    const km = Math.min(max, Math.max(min, hour.visibilityM / 1000));
    look.visibilityKm = Math.round(km / step) * step;
  }
  if (hour.wind !== undefined) {
    const from = (hour.wind.fromDeg * Math.PI) / 180;
    // Scene x is east and z south: toward the wind's source is
    // (sin, -cos) of its bearing.
    look.wind = {
      kmPerS: Math.min(hour.wind.speedMs, WEATHER_LIGHT.maxWindMs) / 1000,
      along: [Math.sin(from), -Math.cos(from)],
    };
  }
  if (hour.radiation !== undefined) {
    const { directWm2, diffuseWm2 } = hour.radiation;
    const total = directWm2 + diffuseWm2;
    if (total >= WEATHER_LIGHT.minLightWm2) {
      look.diffuseShare = diffuseWm2 / total;
    }
  }
  return look;
}

/**
 * How much of the direct sun the weather leaves, 0 to 1: 1 at or below a
 * clear sky's diffuse share at the sun's height, 0 when all the light is
 * diffuse, linear between. 1 for a sun at or below the horizon and without
 * a reading.
 */
export function directSunShare(
  diffuseShare: number | undefined,
  sunElevationRad: number,
): number {
  if (diffuseShare === undefined || !(sunElevationRad > 0)) return 1;
  const k = WEATHER_LIGHT.clearDiffuseToNormal;
  const clear = Math.max(
    WEATHER_LIGHT.clearDiffuseShare,
    k / (k + Math.sin(sunElevationRad)),
  );
  return Math.min(1, Math.max(0, (1 - diffuseShare) / (1 - clear)));
}
