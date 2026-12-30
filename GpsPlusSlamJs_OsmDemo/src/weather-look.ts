/**
 * One hour of weather (`gps-plus-slam-app-framework/weather`) as the city's
 * sky takes it: the cover, the haze's visibility, the clouds' drift and how
 * much of the sun's light comes from the sky. Pure: the rig
 * (`atmosphere-rig.ts`) applies it and keeps today's value for every field
 * this leaves out.
 *
 * THE MAPPING, AND WHY EACH NUMBER IS WHAT IT IS, is in
 * `weather-look.ts.md`; the values are in {@link WEATHER_LIGHT}.
 *
 * @see weather-look.ts.md
 */

import type { WeatherHour } from "gps-plus-slam-app-framework/weather";

/** The mapping's knobs (the sidecar says why each is what it is). */
export const WEATHER_LIGHT = Object.freeze({
  /**
   * The diffuse share of a clear sky at a mid sun: at and below it the sun
   * is whole. Clear-sky diffuse fractions run 0.1 to 0.25 over most of the
   * day; 0.2 keeps a clear noon untouched.
   */
  clearDiffuseShare: 0.2,
  /**
   * How much of the sun a high cloud hides beside a low or middle one: thin
   * high cloud lets the sun through. An estimate.
   */
  highCloudWeight: 1 / 3,
  /**
   * From this height of the sun the hour's sunshine decides, below it the
   * cover: a sunshine instrument has a threshold and reads 0 at a low sun
   * under a clear sky too.
   */
  sunshineFromRad: (10 * Math.PI) / 180,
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
  /** The clouds' usual drift, km/s; the wind at the ground only turns it. */
  driftKmPerS: 0.01,
  /** Below this ground wind, m/s, its direction says nothing. */
  minWindMs: 1,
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
  /** diffuse / (direct + diffuse), 0 to 1, as the cover has it. */
  readonly diffuseShare?: number;
  /** The part of the hour with sunshine, 0 to 1. */
  readonly sunshineShare?: number;
}

/**
 * The share of the sky whose clouds hide the sun: the layers as if they
 * overlapped at random, the total cover where the layers are not known.
 */
function hidingCover(hour: WeatherHour): number | undefined {
  if (hour.cloudLayers === undefined) return hour.cloudCover;
  const { low, mid, high } = hour.cloudLayers;
  return 1 - (1 - low) * (1 - mid) * (1 - high * WEATHER_LIGHT.highCloudWeight);
}

/**
 * The diffuse share under a cover: a clear sky's at 0, 1 under a closed one,
 * rising with the square between.
 */
function diffuseShareUnder(cover: number): number {
  const clear = WEATHER_LIGHT.clearDiffuseShare;
  return clear + (1 - clear) * cover * cover;
}

/** The clouds' drift under a wind at the ground; none in still air. */
function driftIn(wind: WeatherHour["windGround"]): WeatherLook["wind"] {
  if (wind === undefined || wind.speedMs < WEATHER_LIGHT.minWindMs) {
    return undefined;
  }
  const from = (wind.fromDeg * Math.PI) / 180;
  // Scene x is east and z south: toward the wind's source is (sin, -cos)
  // of its bearing.
  return {
    kmPerS: WEATHER_LIGHT.driftKmPerS,
    along: [Math.sin(from), -Math.cos(from)],
  };
}

/** The look of one hour of weather. */
export function weatherLook(hour: WeatherHour): WeatherLook {
  const { min, max, step } = WEATHER_LIGHT.visibilityKm;
  const look: { -readonly [K in keyof WeatherLook]: WeatherLook[K] } = {};
  if (hour.cloudCover !== undefined) look.cloudCover = hour.cloudCover;
  if (hour.visibilityM !== undefined) {
    const km = Math.min(max, Math.max(min, hour.visibilityM / 1000));
    look.visibilityKm = Math.round(km / step) * step;
  }
  const wind = driftIn(hour.windGround);
  if (wind !== undefined) look.wind = wind;
  const hiding = hidingCover(hour);
  if (hiding !== undefined) look.diffuseShare = diffuseShareUnder(hiding);
  if (hour.sunshineShare !== undefined) look.sunshineShare = hour.sunshineShare;
  return look;
}

/**
 * How much of the direct sun the weather leaves, 0 to 1: the hour's sunshine
 * where it is known and the sun stands high enough for it; else 1 at or
 * below a clear sky's diffuse share, 0 when all the light is diffuse, linear
 * between. 1 for a sun at or below the horizon and without a reading.
 */
export function directSunShare(
  look: Pick<WeatherLook, "diffuseShare" | "sunshineShare"> | null,
  sunElevationRad: number,
): number {
  if (look === null || !(sunElevationRad > 0)) return 1;
  const { diffuseShare, sunshineShare } = look;
  if (
    sunshineShare !== undefined &&
    sunElevationRad >= WEATHER_LIGHT.sunshineFromRad
  ) {
    return sunshineShare;
  }
  if (diffuseShare === undefined) return 1;
  return Math.min(
    1,
    (1 - diffuseShare) / (1 - WEATHER_LIGHT.clearDiffuseShare),
  );
}
