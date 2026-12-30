/**
 * One word for an hour of weather. The word never says more than the numbers
 * do: a closed sky without a known amount of rain is "unknown", because most
 * hours under a closed sky are dry.
 *
 * @see weather-state.ts.md
 */

import type { WeatherHour } from './weather-types.js';

export type WeatherState =
  'dry' | 'drizzle' | 'rain' | 'snow' | 'fog' | 'unknown';

/** Where one word ends and the next begins. */
export const WEATHER_STATE_LIMITS = Object.freeze({
  /** From here an hour is wet: the services' smallest amount. */
  wetMmPerH: 0.1,
  rainMmPerH: 0.5,
  /** Fog, as meteorology defines it: a visibility under 1000 m. */
  fogVisibilityM: 1000,
  fogFraction: 0.5,
});

type StateValues = Pick<
  WeatherHour,
  'rainMmPerH' | 'snowMmPerH' | 'visibilityM' | 'fogFraction'
>;

function isFog({ visibilityM, fogFraction }: StateValues): boolean {
  const limits = WEATHER_STATE_LIMITS;
  return (
    (visibilityM !== undefined && visibilityM < limits.fogVisibilityM) ||
    (fogFraction !== undefined && fogFraction >= limits.fogFraction)
  );
}

/** The word for what falls, or undefined when nothing is known to. */
function falling(rain: number, snow: number): WeatherState | undefined {
  const { wetMmPerH, rainMmPerH } = WEATHER_STATE_LIMITS;
  if (snow >= wetMmPerH && snow >= rain) return 'snow';
  if (rain < wetMmPerH) return undefined;
  return rain >= rainMmPerH ? 'rain' : 'drizzle';
}

/** The word for an hour; falling water wins over fog. */
export function weatherState(hour: StateValues): WeatherState {
  const { rainMmPerH: rain, snowMmPerH: snow } = hour;
  const word = falling(rain ?? 0, snow ?? 0);
  if (word !== undefined) return word;
  if (isFog(hour)) return 'fog';
  return rain === undefined || snow === undefined ? 'unknown' : 'dry';
}
