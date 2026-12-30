/**
 * What an answer says about an instant: the pick of the hour, the values
 * that are too old to be believed, and the check of an answer read back from
 * the device's storage.
 *
 * @see weather-answer.ts.md
 */

import { isFiniteNumber, isJsonObject } from '../utils/json-guards.js';
import {
  DAY_MS,
  HOUR_MS,
  type WeatherAnswer,
  type WeatherHour,
  type WeatherServiceId,
  type WeatherValues,
} from './weather-types.js';
import { checkedHours } from './weather-values.js';

/** Hours later than this after the request lose their short-lived values. */
const SHORT_LIVED_MS = DAY_MS;

/** Half of the 6 hours between a long forecast's stamps. */
const MAX_GAP_MS = 3 * HOUR_MS;

/** An answer's hours as the source gives them, and the picks made of them. */
interface Served {
  readonly hours: readonly WeatherHour[];
  readonly picks: Map<string, WeatherHour>;
}

const servedOf = new WeakMap<WeatherAnswer, Served>();

function served(answer: WeatherAnswer): Served {
  const known = servedOf.get(answer);
  if (known !== undefined) return known;
  const { service, fetchedAtMs } = answer;
  const hours = answer.hours.map(({ kind, ...values }): WeatherHour => {
    const origin = { service, fetchedAtMs, kind };
    if (values.atMs <= fetchedAtMs + SHORT_LIVED_MS) {
      return { ...values, origin };
    }
    const {
      rainMmPerH: _rain,
      snowMmPerH: _snow,
      fogFraction: _fog,
      visibilityM: _visibility,
      ...lasting
    } = values;
    return { ...lasting, origin };
  });
  const made = { hours, picks: new Map<string, WeatherHour>() };
  servedOf.set(answer, made);
  return made;
}

/**
 * The hour nearest an instant. Between two stamps up to half of a long
 * forecast's step away; before the first stamp half an hour; after the last
 * one the hour it stands for.
 */
function nearest(
  hours: readonly WeatherHour[],
  atMs: number
): WeatherHour | undefined {
  const found = hours.findIndex((hour) => hour.atMs >= atMs);
  const nextIndex = found === -1 ? hours.length : found;
  const next = hours[nextIndex];
  const previous = hours[nextIndex - 1];
  if (previous === undefined) {
    return next !== undefined && next.atMs - atMs <= HOUR_MS / 2
      ? next
      : undefined;
  }
  const since = atMs - previous.atMs;
  if (next === undefined) return since < HOUR_MS ? previous : undefined;
  const until = next.atMs - atMs;
  if (Math.min(since, until) > MAX_GAP_MS) return undefined;
  return until <= since ? next : previous;
}

/**
 * The hour whose cover counts for one without: the nearest that has one, no
 * further away than the stamps of a long forecast bridge.
 */
function coverSource(
  hours: readonly WeatherHour[],
  near: WeatherHour
): WeatherHour {
  if (near.cloudCover !== undefined) return near;
  let best = near;
  let bestGapMs = Infinity;
  for (const hour of hours) {
    const gapMs = Math.abs(hour.atMs - near.atMs);
    if (hour.cloudCover === undefined || gapMs > MAX_GAP_MS) continue;
    if (gapMs < bestGapMs) {
      best = hour;
      bestGapMs = gapMs;
    }
  }
  return best;
}

/** The cover and its layers, both of one hour so that they fit together. */
function skyOf({
  cloudCover,
  cloudLayers,
}: WeatherHour): Pick<WeatherValues, 'cloudCover' | 'cloudLayers'> {
  return {
    ...(cloudCover === undefined ? {} : { cloudCover }),
    ...(cloudLayers === undefined ? {} : { cloudLayers }),
  };
}

/** The values that describe the hour before a stamp. */
function overTheHour(
  hour: WeatherHour | undefined
): Pick<WeatherValues, 'rainMmPerH' | 'snowMmPerH' | 'sunshineShare'> {
  return {
    ...(hour?.rainMmPerH === undefined ? {} : { rainMmPerH: hour.rainMmPerH }),
    ...(hour?.snowMmPerH === undefined ? {} : { snowMmPerH: hour.snowMmPerH }),
    ...(hour?.sunshineShare === undefined
      ? {}
      : { sunshineShare: hour.sunshineShare }),
  };
}

/**
 * The weather at an instant: the nearest hour, with the amounts and the
 * sunshine of the hour that covers the instant (the first stamp at or after
 * it), and with a neighbour's cover where the hour has none: measured hours
 * often lack it. The same answer and pair of stamps give the SAME object, so a caller
 * tells "still this hour" by reference.
 */
export function hourAt(
  answer: WeatherAnswer,
  atMs: number
): WeatherHour | undefined {
  const { hours, picks } = served(answer);
  const near = nearest(hours, atMs);
  if (near === undefined) return undefined;
  const covering = hours.find(
    (hour) => hour.atMs >= atMs && hour.atMs - atMs < HOUR_MS
  );
  const key = `${near.atMs}|${covering?.atMs ?? ''}`;
  const known = picks.get(key);
  if (known !== undefined) return known;
  const {
    rainMmPerH: _rain,
    snowMmPerH: _snow,
    sunshineShare: _sunshine,
    ...atStamp
  } = near;
  const hour = {
    ...atStamp,
    ...skyOf(coverSource(hours, near)),
    ...overTheHour(covering),
  };
  picks.set(key, hour);
  return hour;
}

/** The answer's hours with a stamp in [fromMs, toMs]. */
export function hoursBetween(
  answer: WeatherAnswer,
  fromMs: number,
  toMs: number
): readonly WeatherHour[] {
  return served(answer).hours.filter(
    (hour) => hour.atMs >= fromMs && hour.atMs <= toMs
  );
}

/** Whether any hour says how much water fell. */
export function knowsRain(hours: readonly WeatherValues[]): boolean {
  return hours.some((hour) => hour.rainMmPerH !== undefined);
}

/** The latest a service's wish to be left alone is believed. */
const MAX_EXPIRY_MS = DAY_MS;

/** The end of a service's wait, held to a day, or nothing without one. */
export function checkedExpiry(
  expiresAtMs: unknown,
  fetchedAtMs: number
): Pick<WeatherAnswer, 'expiresAtMs'> {
  return isFiniteNumber(expiresAtMs)
    ? { expiresAtMs: Math.min(expiresAtMs, fetchedAtMs + MAX_EXPIRY_MS) }
    : {};
}

/**
 * An answer read back from storage, each value checked again; undefined for
 * anything else, one from the future (a clock set back) included.
 */
export function checkedAnswer(
  raw: unknown,
  services: readonly WeatherServiceId[],
  nowMs: number
): WeatherAnswer | undefined {
  if (!isJsonObject(raw)) return undefined;
  const service = services.find((id) => id === raw['service']);
  const { fetchedAtMs, hours: rawHours } = raw;
  if (
    service === undefined ||
    !isFiniteNumber(fetchedAtMs) ||
    fetchedAtMs > nowMs ||
    !Array.isArray(rawHours)
  ) {
    return undefined;
  }
  const hours = checkedHours(rawHours);
  if (hours.length === 0) return undefined;
  return {
    service,
    fetchedAtMs,
    ...checkedExpiry(raw['expiresAtMs'], fetchedAtMs),
    hours,
  };
}
