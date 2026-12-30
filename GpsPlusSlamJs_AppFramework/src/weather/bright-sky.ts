/**
 * Bright Sky, the free door to the German weather service's data, as a
 * weather service: measured hours of the last two days and a forecast, for
 * the part of Europe where its rain amounts are complete.
 *
 * @see bright-sky.ts.md
 */

import { solarPosition } from '../geo/solar-position.js';
import { isJsonObject } from '../utils/json-guards.js';
import {
  DAY_MS,
  HOUR_MS,
  lastAskedMs,
  utcDayStart,
  type WeatherPlace,
  type WeatherService,
  type WeatherWindow,
} from './weather-types.js';
import {
  checkedHours,
  fallenWater,
  scaled,
  stampMs,
} from './weather-values.js';

const URL_BASE = 'https://api.brightsky.dev/weather';

/** Where its rain amounts were found complete, degrees; the edges are a guess. */
const REACH = { south: 36, north: 61, west: -10, east: 20 };

function windowAt(nowMs: number): WeatherWindow {
  return {
    startMs: utcDayStart(nowMs) - 2 * DAY_MS,
    endMs: lastAskedMs(nowMs),
  };
}

/** The ids of the sources that measured rather than forecast. */
function measuringSources(sources: unknown): Set<unknown> {
  const list: readonly unknown[] = Array.isArray(sources) ? sources : [];
  return new Set(
    list.flatMap((source) =>
      isJsonObject(source) &&
      typeof source['observation_type'] === 'string' &&
      source['observation_type'] !== 'forecast'
        ? [source['id']]
        : []
    )
  );
}

/** Whether the sun was up in the middle of the hour before a stamp. */
function sunWasUp(atMs: number, place: WeatherPlace): boolean {
  return (
    solarPosition(atMs - HOUR_MS / 2, place.lat, place.lng).elevationRad > 0
  );
}

export const BRIGHT_SKY: WeatherService = Object.freeze<WeatherService>({
  id: 'bright-sky',
  credit: Object.freeze({
    short: 'Deutscher Wetterdienst',
    text: 'Weather data: Deutscher Wetterdienst via Bright Sky',
    href: 'https://brightsky.dev/',
    licence: Object.freeze({
      name: 'CC BY 4.0',
      href: 'https://creativecommons.org/licenses/by/4.0/',
    }),
  }),
  covers: ({ lat, lng }) =>
    lat >= REACH.south &&
    lat <= REACH.north &&
    lng >= REACH.west &&
    lng <= REACH.east,
  window: windowAt,
  requestUrl: ({ lat, lng }, nowMs) => {
    const { startMs, endMs } = windowAt(nowMs);
    const day = (ms: number): string => new Date(ms).toISOString().slice(0, 10);
    return `${URL_BASE}?lat=${lat}&lon=${lng}&date=${day(startMs)}&last_date=${day(endMs)}&units=dwd`;
  },
  parse: (body, place) => {
    const weather = isJsonObject(body) ? body['weather'] : undefined;
    if (!isJsonObject(body) || !Array.isArray(weather)) {
      throw new TypeError('the answer has no weather list');
    }
    const measured = measuringSources(body['sources']);
    const hours = checkedHours(
      (weather as unknown[]).map((entry) => {
        if (!isJsonObject(entry)) return undefined;
        const atMs = stampMs(entry['timestamp']);
        if (atMs === undefined) return undefined;
        return {
          atMs,
          kind: measured.has(entry['source_id']) ? 'measured' : 'forecast',
          cloudCover: scaled(entry['cloud_cover'], 0.01),
          visibilityM: entry['visibility'],
          relativeHumidity: scaled(entry['relative_humidity'], 0.01),
          temperatureC: entry['temperature'],
          windGround: {
            speedMs: scaled(entry['wind_speed'], 1 / 3.6),
            fromDeg: entry['wind_direction'],
          },
          ...fallenWater(entry['precipitation'], entry['condition'] === 'snow'),
          // A dark hour has no sunshine under any sky.
          sunshineShare: sunWasUp(atMs, place)
            ? scaled(entry['sunshine'], 1 / 60)
            : undefined,
        };
      })
    );
    if (hours.length === 0) throw new TypeError('the answer has no hours');
    return hours;
  },
});
