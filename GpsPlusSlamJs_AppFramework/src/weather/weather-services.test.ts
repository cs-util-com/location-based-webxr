/**
 * The two services' requests and parsers, on real answers.
 *
 * WHY THESE TESTS MATTER. Both services say "rain" in their own way: another
 * hour, another unit, another word. A slip here is a wet street under a dry
 * sky one hour off, which nothing further down can notice.
 */

import { describe, expect, it } from 'vitest';

import { BRIGHT_SKY } from './bright-sky.js';
import { MET_NORWAY } from './met-norway.js';
import {
  BRIGHT_SKY_ANSWER,
  BRIGHT_SKY_WITHOUT_AMOUNTS,
  MET_ANSWER,
} from './weather-fixtures.js';
import { knowsRain } from './weather-answer.js';
import { roundedPlace, type WeatherService } from './weather-types.js';

const PLACE = { lat: 59.9, lng: 10.8 };
const NOW = Date.parse('2026-12-30T12:20Z');
const at = (iso: string): number => Date.parse(iso);

function hour(service: WeatherService, body: unknown, iso: string) {
  const found = service
    .parse(body, PLACE)
    .find(({ atMs }) => atMs === Date.parse(iso));
  if (found === undefined) throw new Error(`no hour at ${iso}`);
  return found;
}

describe('MET Norway', () => {
  // Why this test matters: any other shape of request (a header, more
  // decimals) is refused or tells the service more than it needs.
  it('asks with the place alone', () => {
    expect(MET_NORWAY.requestUrl(PLACE, NOW)).toBe(
      'https://api.met.no/weatherapi/locationforecast/2.0/complete?lat=59.9&lon=10.8'
    );
    expect(MET_NORWAY.window(NOW)).toEqual({
      startMs: at('2026-12-30T12:00Z'),
      endMs: at('2027-01-06T00:00Z'),
    });
  });

  // Why this test matters: the unit of every field, on a real hour.
  it('reads the values at a stamp', () => {
    const read = hour(MET_NORWAY, MET_ANSWER, '2026-12-30T14:00Z');
    expect(read.kind).toBe('forecast');
    expect(read.cloudCover).toBe(1);
    expect(read.cloudLayers?.low).toBeCloseTo(0.973, 12);
    expect(read.cloudLayers?.mid).toBeCloseTo(0.995, 12);
    expect(read.cloudLayers?.high).toBeCloseTo(0.132, 12);
    expect(read.fogFraction).toBe(0);
    expect(read.relativeHumidity).toBeCloseTo(0.932, 12);
    expect(read.temperatureC).toBe(-1.2);
    expect(read.windGround).toEqual({ speedMs: 2.4, fromDeg: 71 });
    expect(read.visibilityM).toBeUndefined();
  });

  // Why this test matters: the service gives the hour AFTER a stamp. The
  // 0.6 mm it lists at 13:00 fall until 14:00; sleet counts as rain.
  it('moves the amounts to the end of their hour', () => {
    const first = hour(MET_NORWAY, MET_ANSWER, '2026-12-30T13:00Z');
    expect(first.rainMmPerH).toBeUndefined();
    expect(first.snowMmPerH).toBeUndefined();
    const snow = hour(MET_NORWAY, MET_ANSWER, '2026-12-30T14:00Z');
    expect([snow.rainMmPerH, snow.snowMmPerH]).toEqual([0, 0.6]);
    const sleet = hour(MET_NORWAY, MET_ANSWER, '2026-12-30T16:00Z');
    expect([sleet.rainMmPerH, sleet.snowMmPerH]).toEqual([0.7, 0]);
  });

  // Why this test matters: a sum over 6 hours read as one hour's rain would
  // be up to six times too much.
  it('leaves the 6-hour sums out', () => {
    const last = hour(MET_NORWAY, MET_ANSWER, '2027-01-08T12:00Z');
    expect(last.cloudCover).toBeDefined();
    expect(last.rainMmPerH).toBeUndefined();
  });
});

describe('Bright Sky', () => {
  // Why this test matters: the span is whole days from the clock, so the
  // request never tells the time the scene shows.
  it('asks for whole days around today', () => {
    expect(BRIGHT_SKY.requestUrl(PLACE, NOW)).toBe(
      'https://api.brightsky.dev/weather?lat=59.9&lon=10.8&date=2026-12-28&last_date=2027-01-06&units=dwd'
    );
  });

  // Why this test matters: km/h against m/s, and percent against shares.
  it('reads a forecast hour in the block units', () => {
    const read = hour(BRIGHT_SKY, BRIGHT_SKY_ANSWER, '2026-12-30T16:00Z');
    expect(read.kind).toBe('forecast');
    expect(read.cloudCover).toBeCloseTo(0.77, 12);
    expect(read.visibilityM).toBe(14_900);
    expect(read.temperatureC).toBe(-1.2);
    expect(read.windGround?.speedMs).toBeCloseTo(9.3 / 3.6, 12);
    expect(read.windGround?.fromDeg).toBe(27);
    expect(read.relativeHumidity).toBeUndefined();
    expect([read.rainMmPerH, read.snowMmPerH]).toEqual([0, 0.1]);
  });

  // Why this test matters: a measured gap (cover null) must stay a gap, and
  // sleet counts as rain here as with the other service.
  it('tells measured from forecast and keeps gaps', () => {
    const measured = hour(BRIGHT_SKY, BRIGHT_SKY_ANSWER, '2026-12-28T01:00Z');
    expect(measured.kind).toBe('measured');
    expect(measured.cloudCover).toBeUndefined();
    expect([measured.rainMmPerH, measured.snowMmPerH]).toEqual([0, 0]);
    const sleet = hour(BRIGHT_SKY, BRIGHT_SKY_ANSWER, '2027-01-01T00:00Z');
    expect([sleet.rainMmPerH, sleet.snowMmPerH]).toEqual([0.3, 0]);
  });

  // Why this test matters: 0 minutes of sunshine at night would read as a
  // closed sky.
  it('gives sunshine by day only', () => {
    const [entry] = BRIGHT_SKY_ANSWER.weather;
    const body = {
      weather: ['2026-12-30T12:00:00+00:00', '2026-12-30T22:00:00+00:00'].map(
        (timestamp) => ({ ...entry, timestamp, sunshine: 15 })
      ),
    };
    const day = hour(BRIGHT_SKY, body, '2026-12-30T12:00Z');
    expect(day.sunshineShare).toBeCloseTo(0.25, 12);
    expect(
      hour(BRIGHT_SKY, body, '2026-12-30T22:00Z').sunshineShare
    ).toBeUndefined();
  });

  // Why this test matters: outside its reach it answers without amounts; the
  // word "rain" beside a missing amount must not become an amount.
  it('knows no rain where it has no amounts', () => {
    const hours = BRIGHT_SKY.parse(BRIGHT_SKY_WITHOUT_AMOUNTS, PLACE);
    expect(hours).toHaveLength(3);
    expect(knowsRain(hours)).toBe(false);
  });

  it('covers its box and nothing else', () => {
    // Why: outside the box its answers lack the rain the block needs.
    for (const [lat, lng] of [
      [36, -10],
      [61, 20],
      [48, 10],
    ]) {
      expect(BRIGHT_SKY.covers({ lat: lat!, lng: lng! })).toBe(true);
    }
    for (const [lat, lng] of [
      [35.9, 0],
      [61.1, 0],
      [48, -10.1],
      [48, 20.1],
    ]) {
      expect(BRIGHT_SKY.covers({ lat: lat!, lng: lng! })).toBe(false);
    }
  });
});

describe('both services', () => {
  // Why this test matters: this is the one place the two meanings of a stamp
  // meet. The same 0.8 mm between 13:00 and 14:00 must be the same hour.
  it('put the same rain on the same hour', () => {
    const met = {
      properties: {
        timeseries: [
          {
            time: '2026-12-30T13:00:00Z',
            data: {
              instant: { details: {} },
              next_1_hours: {
                summary: { symbol_code: 'rain' },
                details: { precipitation_amount: 0.8 },
              },
            },
          },
        ],
      },
    };
    const bright = {
      weather: [
        {
          timestamp: '2026-12-30T14:00:00+00:00',
          precipitation: 0.8,
          condition: 'rain',
        },
      ],
    };
    const wet = (service: WeatherService, body: unknown) =>
      service
        .parse(body, PLACE)
        .filter((h) => (h.rainMmPerH ?? 0) > 0)
        .map((h) => [h.atMs, h.rainMmPerH]);
    const expected = [[at('2026-12-30T14:00Z'), 0.8]];
    expect(wet(MET_NORWAY, met)).toEqual(expected);
    expect(wet(BRIGHT_SKY, bright)).toEqual(expected);
  });

  // Why this test matters: a body of another shape is a failure that moves
  // on to the next service, never an empty success.
  it('refuse a body without hours', () => {
    for (const service of [MET_NORWAY, BRIGHT_SKY]) {
      for (const body of [
        null,
        [],
        'x',
        {},
        { weather: [], properties: { timeseries: [] } },
        { weather: [{ timestamp: 'now' }] },
      ]) {
        expect(() => service.parse(body, PLACE)).toThrow(TypeError);
      }
    }
  });
});

describe('roundedPlace', () => {
  // Why this test matters: it is all that leaves the device, and a map
  // panned around the world gives longitudes past 180.
  it('rounds to a tenth and wraps the longitude', () => {
    expect(roundedPlace({ lat: 46.9822, lng: 7.7769 })).toEqual({
      lat: 47,
      lng: 7.8,
    });
    expect(roundedPlace({ lat: -0.01, lng: 367.77 })).toEqual({
      lat: 0,
      lng: 7.8,
    });
    expect(roundedPlace({ lat: 0, lng: 179.99 })?.lng).toBe(-180);
    expect(roundedPlace({ lat: 91, lng: 0 })).toBeUndefined();
    expect(roundedPlace({ lat: Number.NaN, lng: 0 })).toBeUndefined();
  });
});
