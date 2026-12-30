/**
 * The word for an hour.
 *
 * WHY THESE TESTS MATTER. Most hours under a closed sky are dry; an app that
 * makes streets wet by the word must never be told "rain" by a cloud.
 */

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import type { WeatherHour } from './weather-types.js';
import { weatherState } from './weather-state.js';

describe('weatherState', () => {
  // Why: cover alone says nothing about rain, nor that it is dry.
  it('never makes rain, or a dry hour, of a cover without an amount', () => {
    const closed: WeatherHour = {
      atMs: 0,
      cloudCover: 1,
      origin: { service: 'met-norway', fetchedAtMs: 0, kind: 'forecast' },
    };
    expect(weatherState(closed)).toBe('unknown');
    fc.assert(
      fc.property(fc.double({ min: 0, max: 1, noNaN: true }), (cloudCover) => {
        const hour: WeatherHour = { ...closed, cloudCover };
        expect(weatherState(hour)).toBe('unknown');
      })
    );
  });

  // Why: each border decides between two looks; both sides are pinned.
  it.each([
    [{ rainMmPerH: 0, snowMmPerH: 0 }, 'dry'],
    [{ rainMmPerH: 0.09, snowMmPerH: 0 }, 'dry'],
    [{ rainMmPerH: 0.1, snowMmPerH: 0 }, 'drizzle'],
    [{ rainMmPerH: 0.49, snowMmPerH: 0 }, 'drizzle'],
    [{ rainMmPerH: 0.5, snowMmPerH: 0 }, 'rain'],
    [{ rainMmPerH: 0, snowMmPerH: 0.1 }, 'snow'],
    [{ rainMmPerH: 0, snowMmPerH: 0.09 }, 'dry'],
    [{ rainMmPerH: 0.3, snowMmPerH: 0.3 }, 'snow'],
    [{ rainMmPerH: 0.6, snowMmPerH: 0.3 }, 'rain'],
    [{ rainMmPerH: 0, snowMmPerH: 0, visibilityM: 999 }, 'fog'],
    [{ rainMmPerH: 0, snowMmPerH: 0, visibilityM: 1000 }, 'dry'],
    [{ fogFraction: 0.5 }, 'fog'],
    [{ fogFraction: 0.49 }, 'unknown'],
    [{ rainMmPerH: 1, snowMmPerH: 0, visibilityM: 200 }, 'rain'],
    [{ visibilityM: 9000 }, 'unknown'],
  ] as const)('names %j %s', (hour, state) => {
    expect(weatherState(hour)).toBe(state);
  });
});
