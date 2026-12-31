/**
 * Any JSON as an answer.
 *
 * WHY THIS TEST MATTERS. The answers come from outside, and so do the stored
 * records in a sense: whatever arrives must be refused or give values in
 * range, never a cover of 150 % (the sky refuses it with an exception) or a
 * rain of NaN.
 */

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { BRIGHT_SKY } from './bright-sky.js';
import { MET_NORWAY } from './met-norway.js';
import { checkedAnswer } from './weather-answer.js';
import { roundedPlace, type WeatherValues } from './weather-types.js';

const PLACE = { lat: 50, lng: 10 };
const value = fc.oneof(
  fc.double(),
  fc.integer({ min: -200, max: 1200 }),
  fc.constantFrom(null, '5', true, [], {}, 'snow', 'rain', 1e308)
);
const stamp = fc.oneof(
  fc.constantFrom(
    '2026-12-30T12:00:00Z',
    '2026-12-30T13:00:00+00:00',
    '2026-13-45T99:00:00Z',
    'x'
  ),
  value
);
const record = (...names: string[]) =>
  fc.record(Object.fromEntries(names.map((n) => [n, value])), {
    requiredKeys: [],
  });
const met = fc.record({
  properties: fc.record({
    timeseries: fc.array(
      fc.record({
        time: stamp,
        data: fc.record({
          instant: fc.record({
            details: record(
              'cloud_area_fraction',
              'cloud_area_fraction_low',
              'cloud_area_fraction_medium',
              'cloud_area_fraction_high',
              'fog_area_fraction',
              'relative_humidity',
              'air_temperature',
              'wind_speed',
              'wind_from_direction'
            ),
          }),
          next_1_hours: fc.oneof(
            value,
            fc.record({
              summary: record('symbol_code'),
              details: record('precipitation_amount'),
            })
          ),
        }),
      })
    ),
  }),
});
const bright = fc.record({
  weather: fc.array(
    fc
      .tuple(
        stamp,
        record(
          'source_id',
          'precipitation',
          'sunshine',
          'temperature',
          'wind_direction',
          'wind_speed',
          'cloud_cover',
          'relative_humidity',
          'visibility',
          'condition'
        )
      )
      .map(([timestamp, rest]) => ({ timestamp, ...rest }))
  ),
  sources: fc.oneof(value, fc.array(record('id', 'observation_type'))),
});

/** Every known value lies in [min, max]; one that is missing is fine. */
function expectWithin(
  values: readonly (number | undefined)[],
  min: number,
  max: number
): void {
  for (const v of values) {
    if (v !== undefined) expect(v >= min && v <= max).toBe(true);
  }
}

function expectInRange(hours: readonly WeatherValues[]): void {
  const stamps = hours.map(({ atMs }) => atMs);
  expect(stamps).toEqual([...new Set(stamps)].sort((a, b) => a - b));
  for (const hour of hours) {
    const { low, mid, high } = hour.cloudLayers ?? {};
    const { speedMs, fromDeg } = hour.windGround ?? {};
    expectWithin([hour.cloudCover, low, mid, high, hour.fogFraction], 0, 1);
    expectWithin([hour.relativeHumidity, hour.sunshineShare], 0, 1);
    expectWithin([hour.rainMmPerH, hour.snowMmPerH], 0, 500);
    expectWithin([hour.visibilityM], 0, 1_000_000);
    expectWithin([hour.temperatureC], -100, 70);
    expectWithin([speedMs], 0, 150);
    expectWithin([fromDeg], 0, 360);
    expect(fromDeg).not.toBe(360);
  }
}

function parsed(run: () => readonly WeatherValues[]) {
  try {
    return run();
  } catch (error) {
    expect(error).toBeInstanceOf(TypeError);
    return [];
  }
}

describe('any answer', () => {
  it('is refused or gives values in range', () => {
    fc.assert(
      fc.property(fc.oneof(met, bright, fc.jsonValue()), (body) => {
        expectInRange(parsed(() => MET_NORWAY.parse(body, PLACE)));
        expectInRange(parsed(() => BRIGHT_SKY.parse(body, PLACE)));
      })
    );
  });

  // Why: JSON keeps the sign of -0, and a stamp of -0 is not equal to 0.
  it('keeps an hour stored with a stamp of -0, as 0', () => {
    const raw = {
      service: 'met-norway',
      fetchedAtMs: 0,
      expiresAtMs: 0,
      hours: [{ atMs: -0, kind: 'measured' }],
    };
    const answer = checkedAnswer(raw, ['met-norway'], 1000);
    expect(answer?.hours).toEqual([{ atMs: 0, kind: 'measured' }]);
  });

  it('is refused or gives values in range when read back from storage', () => {
    const hour = fc.record(
      {
        atMs: fc.oneof(fc.integer(), value),
        kind: fc.constantFrom('measured', 'forecast', 'guess'),
        cloudCover: value,
        cloudLayers: record('low', 'mid', 'high'),
        visibilityM: value,
        rainMmPerH: value,
        snowMmPerH: value,
        sunshineShare: value,
        windGround: record('speedMs', 'fromDeg'),
      },
      { requiredKeys: ['atMs', 'kind'] }
    );
    fc.assert(
      fc.property(
        fc.oneof(
          fc.jsonValue(),
          fc.record({
            service: fc.constantFrom('met-norway', 'other'),
            fetchedAtMs: fc.oneof(fc.integer(), value),
            expiresAtMs: value,
            hours: fc.array(hour),
          })
        ),
        (raw) => {
          const answer = checkedAnswer(raw, ['met-norway'], 1000);
          if (answer !== undefined) expectInRange(answer.hours);
        }
      ),
      {
        // Why: JSON keeps the sign of -0, so a stored stamp can be one; found
        // with seed 1991142598.
        examples: [
          [
            {
              service: 'met-norway',
              fetchedAtMs: 0,
              expiresAtMs: 0,
              hours: [{ atMs: -0, kind: 'measured' }],
            },
          ],
        ],
      }
    );
  });
});

describe('any place', () => {
  // Why: one more decimal would tell a service the street.
  it('leaves with one decimal at most', () => {
    fc.assert(
      fc.property(
        fc.double({ min: -90, max: 90, noNaN: true }),
        fc.double({ min: -1000, max: 1000, noNaN: true }),
        (lat, lng) => {
          const place = roundedPlace({ lat, lng })!;
          for (const service of [MET_NORWAY, BRIGHT_SKY]) {
            const query = new URL(service.requestUrl(place, 0)).searchParams;
            expect(query.get('lat')).toMatch(/^-?\d{1,2}(\.\d)?$/);
            expect(query.get('lon')).toMatch(/^-?\d{1,3}(\.\d)?$/);
          }
        }
      )
    );
  });
});
