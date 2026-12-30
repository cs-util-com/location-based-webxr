/**
 * MET Norway's location forecast as a weather service: the whole Earth, from
 * the running hour on.
 *
 * ITS AMOUNTS ARE MOVED BY ONE HOUR. The service gives the water that falls
 * in the hour AFTER a stamp; the block's hours hold the hour BEFORE theirs.
 *
 * THE REQUEST IS A SIMPLE ONE (no header of our own): the service refuses a
 * preflight, and tells websites apart by the `Origin` the browser sends.
 *
 * @see met-norway.ts.md
 */

import { isJsonObject } from '../utils/json-guards.js';
import { HOUR_MS, lastAskedMs, type WeatherService } from './weather-types.js';
import {
  checkedHours,
  fallenWater,
  scaled,
  stampMs,
} from './weather-values.js';

const URL_BASE = 'https://api.met.no/weatherapi/locationforecast/2.0/complete';

/** `value[a][b]...` through JSON objects, or undefined. */
function dig(value: unknown, ...path: readonly string[]): unknown {
  let at = value;
  for (const key of path) {
    if (!isJsonObject(at)) return undefined;
    at = at[key];
  }
  return at;
}

/** The values at a stamp, raw. */
function atStamp(entry: unknown): Record<string, unknown> {
  const get = (name: string): unknown =>
    dig(entry, 'data', 'instant', 'details', name);
  const share = (name: string): number | undefined => scaled(get(name), 0.01);
  return {
    cloudCover: share('cloud_area_fraction'),
    cloudLayers: {
      low: share('cloud_area_fraction_low'),
      mid: share('cloud_area_fraction_medium'),
      high: share('cloud_area_fraction_high'),
    },
    fogFraction: share('fog_area_fraction'),
    relativeHumidity: share('relative_humidity'),
    temperatureC: get('air_temperature'),
    windGround: {
      speedMs: get('wind_speed'),
      fromDeg: get('wind_from_direction'),
    },
  };
}

/** The water of the hour after a stamp; sums over 6 hours are not read. */
function hourAfter(entry: unknown): ReturnType<typeof fallenWater> {
  const symbol = dig(entry, 'data', 'next_1_hours', 'summary', 'symbol_code');
  return fallenWater(
    dig(entry, 'data', 'next_1_hours', 'details', 'precipitation_amount'),
    typeof symbol === 'string' && symbol.includes('snow')
  );
}

export const MET_NORWAY: WeatherService = Object.freeze<WeatherService>({
  id: 'met-norway',
  credit: Object.freeze({
    short: 'MET Norway',
    text: 'Based on data from MET Norway',
    href: 'https://api.met.no/',
    licence: Object.freeze({
      name: 'CC BY 4.0',
      href: 'https://creativecommons.org/licenses/by/4.0/',
    }),
  }),
  covers: () => true,
  window: (nowMs) => ({
    startMs: Math.floor(nowMs / HOUR_MS) * HOUR_MS,
    endMs: lastAskedMs(nowMs),
  }),
  requestUrl: ({ lat, lng }) => `${URL_BASE}?lat=${lat}&lon=${lng}`,
  parse: (body) => {
    const series = dig(body, 'properties', 'timeseries');
    if (!Array.isArray(series)) {
      throw new TypeError('the forecast has no time series');
    }
    const raw = new Map<number, Record<string, unknown>>();
    const add = (atMs: number, values: Record<string, unknown>): void => {
      raw.set(atMs, { atMs, kind: 'forecast', ...raw.get(atMs), ...values });
    };
    for (const entry of series as unknown[]) {
      const atMs = stampMs(dig(entry, 'time'));
      if (atMs === undefined) continue;
      add(atMs, atStamp(entry));
      const water = hourAfter(entry);
      if (water.rainMmPerH !== undefined) add(atMs + HOUR_MS, water);
    }
    const hours = checkedHours([...raw.values()]);
    if (hours.length === 0) throw new TypeError('the forecast has no hours');
    return hours;
  },
});
