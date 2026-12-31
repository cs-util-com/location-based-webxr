/**
 * The one check every weather value passes, from a service's answer or from
 * the device's storage: each value on its own, and one that is missing, no
 * finite number or out of range is left out, so a broken field costs that
 * field and nothing else.
 *
 * @see weather-values.ts.md
 */

import { normalizeBearingDeg } from '../utils/bearing-degrees.js';
import { isFiniteNumber, isJsonObject } from '../utils/json-guards.js';
import type { WeatherValues } from './weather-types.js';

/**
 * What each single number may be. The bounds past 0 and 1 lie beyond every
 * weather record on Earth: they refuse a wrong unit or a filler such as
 * 9999, not an extreme day.
 */
const RANGES = {
  cloudCover: [0, 1],
  visibilityM: [0, 1_000_000],
  fogFraction: [0, 1],
  relativeHumidity: [0, 1],
  temperatureC: [-100, 70],
  rainMmPerH: [0, 500],
  snowMmPerH: [0, 500],
  sunshineShare: [0, 1],
} as const;

const NUMBER_FIELDS = Object.keys(RANGES) as (keyof typeof RANGES)[];

const MAX_WIND_MS = 150;

/** The value as a finite number in [min, max], or undefined. */
function inRange(value: unknown, min: number, max: number): number | undefined {
  return isFiniteNumber(value) && value >= min && value <= max
    ? value
    : undefined;
}

function checkedLayers(value: unknown): WeatherValues['cloudLayers'] {
  if (!isJsonObject(value)) return undefined;
  const low = inRange(value['low'], 0, 1);
  const mid = inRange(value['mid'], 0, 1);
  const high = inRange(value['high'], 0, 1);
  return low === undefined || mid === undefined || high === undefined
    ? undefined
    : { low, mid, high };
}

function checkedWind(value: unknown): WeatherValues['windGround'] {
  if (!isJsonObject(value)) return undefined;
  const speedMs = inRange(value['speedMs'], 0, MAX_WIND_MS);
  const fromDeg = inRange(value['fromDeg'], -360, 360);
  return speedMs === undefined || fromDeg === undefined
    ? undefined
    : { speedMs, fromDeg: normalizeBearingDeg(fromDeg) };
}

/**
 * One hour with only the values that check out, or undefined when it has no
 * stamp or does not say whether it was measured.
 */
function checkedValues(raw: unknown): WeatherValues | undefined {
  if (!isJsonObject(raw)) return undefined;
  const { atMs, kind } = raw;
  if (!isFiniteNumber(atMs)) return undefined;
  if (kind !== 'measured' && kind !== 'forecast') return undefined;
  const numbers: Partial<Record<keyof typeof RANGES, number>> = {};
  for (const field of NUMBER_FIELDS) {
    const [min, max] = RANGES[field];
    const value = inRange(raw[field], min, max);
    if (value !== undefined) numbers[field] = value;
  }
  const cloudLayers = checkedLayers(raw['cloudLayers']);
  const windGround = checkedWind(raw['windGround']);
  return {
    // JSON can hold -0; adding 0 makes it the plain 0.
    atMs: atMs + 0,
    kind,
    ...numbers,
    ...(cloudLayers === undefined ? {} : { cloudLayers }),
    ...(windGround === undefined ? {} : { windGround }),
  };
}

/** The hours that check out, by stamp; of two with one stamp the first. */
export function checkedHours(raws: readonly unknown[]): WeatherValues[] {
  const byStamp = new Map<number, WeatherValues>();
  for (const raw of raws) {
    const hour = checkedValues(raw);
    if (hour !== undefined && !byStamp.has(hour.atMs)) {
      byStamp.set(hour.atMs, hour);
    }
  }
  return [...byStamp.values()].sort((a, b) => a.atMs - b.atMs);
}

/** A number times a factor, or undefined for anything that is no number. */
export function scaled(value: unknown, factor: number): number | undefined {
  return isFiniteNumber(value) ? value * factor : undefined;
}

/**
 * Water that fell in an hour, as rain or as snow: a known amount of the one
 * is a known zero of the other. Nothing when the amount is not known.
 */
export function fallenWater(
  mm: unknown,
  asSnow: boolean
): { readonly rainMmPerH?: number; readonly snowMmPerH?: number } {
  if (!isFiniteNumber(mm)) return {};
  return asSnow
    ? { rainMmPerH: 0, snowMmPerH: mm }
    : { rainMmPerH: mm, snowMmPerH: 0 };
}

/** A stamp as ISO 8601 with its zone, ms since the epoch, or undefined. */
export function stampMs(value: unknown): number | undefined {
  if (
    typeof value !== 'string' ||
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d)?(Z|[+-]\d\d:\d\d)$/.test(value)
  ) {
    return undefined;
  }
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? undefined : ms;
}
