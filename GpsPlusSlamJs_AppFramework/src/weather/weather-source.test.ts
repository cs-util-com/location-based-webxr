/**
 * The source: who is asked, when, what is kept, and what is given meanwhile.
 *
 * WHY THESE TESTS MATTER. The promises here are made to the user (little
 * leaves the device, weather loaded at home works outdoors) and to two free
 * services (few requests); each one breaks without a visible sign. The fetch
 * and the store are replaced at their boundary, everything else is real.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { KeyValueStore } from '../storage/key-value-db.js';
import { MAX_PLACES, STORAGE_TIMEOUT_MS } from './weather-memory.js';
import {
  createWeatherSource,
  REFRESH_AFTER_MS,
  RETRY_AFTER_MS,
  SERVICE_TIMEOUT_MS,
  type WeatherFetch,
  type WeatherSource,
} from './weather-source.js';
import { weatherState } from './weather-state.js';
import { DAY_MS, HOUR_MS } from './weather-types.js';

/** Inside the reach of both services. */
const PLACE = { lat: 46.9822, lng: 7.7769 };
/** MET Norway only. */
const FAR = { lat: 40.71, lng: -74.01 };
const NOON = Date.parse('2026-12-30T12:00Z');

let nowMs = NOON;
beforeEach(() => {
  nowMs = NOON;
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

const hoursFrom = (startMs: number, count: number): number[] =>
  Array.from({ length: count }, (_, i) => startMs + i * HOUR_MS);

/** 60 hourly stamps from now, then one every 6 hours: rain under a closed sky. */
function metBody(cover = 100): unknown {
  const start = Math.floor(nowMs / HOUR_MS) * HOUR_MS;
  const hourly = hoursFrom(start, 60);
  const long = hoursFrom(0, 20).map((ms) => start + 60 * HOUR_MS + ms * 6);
  return {
    properties: {
      timeseries: [...hourly, ...long].map((ms) => ({
        time: new Date(ms).toISOString().replace('.000', ''),
        data: {
          instant: {
            details: { cloud_area_fraction: cover, fog_area_fraction: 100 },
          },
          ...(hourly.includes(ms)
            ? {
                next_1_hours: {
                  summary: { symbol_code: 'rain' },
                  details: { precipitation_amount: 1 },
                },
              }
            : {}),
        },
      })),
    },
  };
}

/** Every hour from two days back, dry under half a sky. */
function brightBody(precipitation: number | null = 0): unknown {
  const start = Math.floor(nowMs / DAY_MS) * DAY_MS - 2 * DAY_MS;
  return {
    weather: hoursFrom(start, 9 * 24).map((ms) => ({
      timestamp: new Date(ms).toISOString().replace('.000Z', '+00:00'),
      cloud_cover: 50,
      visibility: 800,
      precipitation,
    })),
  };
}

const isMet = (url: string): boolean => url.includes('api.met.no');

/** A fetch that records its calls and answers for both services. */
function network(
  respond: (url: string) => unknown = (url) =>
    isMet(url) ? metBody() : brightBody(),
  headers: Record<string, string> = {}
) {
  const urls: string[] = [];
  const inits: object[] = [];
  const fetch: WeatherFetch = async (url, init) => {
    urls.push(url);
    inits.push(init);
    const body = await respond(url);
    return {
      ok: true,
      status: 200,
      headers: { get: (name) => headers[name.toLowerCase()] ?? null },
      json: () => Promise.resolve(body),
    };
  };
  return { urls, inits, fetch };
}

const offline: WeatherFetch = () => Promise.reject(new Error('offline'));
const silent: WeatherFetch = () => new Promise(() => {});

function mapStore(map = new Map<string, unknown>()): KeyValueStore & {
  map: Map<string, unknown>;
} {
  return {
    map,
    get: (key) => Promise.resolve(structuredClone(map.get(key))),
    put: (key, value) => {
      map.set(key, structuredClone(value));
      return Promise.resolve();
    },
    delete: (key) => {
      map.delete(key);
      return Promise.resolve();
    },
    keys: () => Promise.resolve([...map.keys()]),
  };
}

/** 0 draws MET Norway first, 0.99 Bright Sky. */
const MET_FIRST = 0;
const BRIGHT_FIRST = 0.99;

function sourceOn(
  fetch: WeatherFetch,
  store: KeyValueStore | null = null,
  draw = MET_FIRST
) {
  const warn = vi.fn();
  const source = createWeatherSource({
    fetch,
    store,
    random: () => draw,
    now: () => nowMs,
    warn,
  });
  return { source, warn };
}

const settle = () => vi.advanceTimersByTimeAsync(0);

async function loaded(
  source: WeatherSource,
  place = PLACE,
  atMs = nowMs
): Promise<void> {
  source.load(place, atMs);
  await settle();
}

describe('asking', () => {
  // Why: the first service answers, with what the caller reads from it.
  it('gives the hour, its origin and the credit of who answered', async () => {
    const { urls, inits, fetch } = network();
    const { source } = sourceOn(fetch);
    const heard = vi.fn();
    source.subscribe(heard);
    source.load(PLACE, NOON + 1);
    expect(source.status(PLACE)).toBe('loading');
    expect(source.at(PLACE, NOON + 1)).toBeUndefined();
    expect(source.credit(PLACE)).toBeUndefined();
    await settle();
    expect(urls).toHaveLength(1);
    // No header: the service refuses the preflight a header would cause.
    expect(Object.keys(inits[0]!)).toEqual(['signal']);
    expect(heard).toHaveBeenCalled();
    expect(source.status(PLACE)).toBe('ready');
    const hour = source.at(PLACE, NOON + 1)!;
    expect(hour.cloudCover).toBe(1);
    expect(weatherState(hour)).toBe('rain');
    expect(hour.origin).toEqual({
      service: 'met-norway',
      fetchedAtMs: NOON,
      kind: 'forecast',
    });
    expect(source.credit(PLACE)?.text).toBe('Based on data from MET Norway');
  });

  // Why: a view re-applies its look when the object changes; steps inside
  // one hour must not change it.
  it('gives the same object inside the same hour', async () => {
    const { source } = sourceOn(network().fetch);
    await loaded(source);
    const hour = source.at(PLACE, NOON + 60_000);
    expect(source.at(PLACE, NOON + 600_000)).toBe(hour);
    expect(source.at(PLACE, NOON + 40 * 60_000)).not.toBe(hour);
  });

  // Why: a long forecast has a stamp every 6 hours; between two of them the
  // sky must not fall back to the fixed one.
  it('knows the sky between the stamps of a long forecast', async () => {
    const { source } = sourceOn(network().fetch);
    await loaded(source);
    expect(source.at(PLACE, NOON + 63 * HOUR_MS)?.cloudCover).toBe(1);
    expect(source.at(PLACE, NOON - HOUR_MS)).toBeUndefined();
  });

  // Why: a range is read for a chart or a day's plan and must stay silent.
  it('gives a range of hours without a request', async () => {
    const { urls, fetch } = network();
    const { source } = sourceOn(fetch);
    expect(source.range(PLACE, NOON, NOON + DAY_MS)).toEqual([]);
    await settle();
    expect(urls).toEqual([]);
    await loaded(source);
    const hours = source.range(PLACE, NOON, NOON + 3 * HOUR_MS);
    expect(hours.map(({ atMs }) => atMs)).toEqual(hoursFrom(NOON, 4));
    expect(urls).toHaveLength(1);
  });

  // Why: two callers, or a caller on every frame, are one request.
  it('shares one request between calls for one rounded place', async () => {
    const { urls, fetch } = network();
    const { source } = sourceOn(fetch);
    source.load(PLACE, NOON);
    source.load({ lat: 47.01, lng: 7.81 }, NOON);
    await settle();
    source.load(PLACE, NOON + HOUR_MS);
    await settle();
    expect(urls).toHaveLength(1);
  });

  // Why: a scene of last month would send the place for nothing; the
  // service without past hours is not asked about yesterday.
  it('asks nobody who cannot cover the time', async () => {
    const { urls, fetch } = network();
    const { source } = sourceOn(fetch);
    await loaded(source, PLACE, NOON - 30 * DAY_MS);
    await loaded(source, PLACE, NOON + 8 * DAY_MS);
    await loaded(source, FAR, NOON - DAY_MS);
    expect(urls).toEqual([]);
    expect(source.status(PLACE)).toBe('idle');
    await loaded(source, PLACE, NOON - DAY_MS);
    expect(urls.map(isMet)).toEqual([false]);
    expect(source.at(PLACE, NOON - DAY_MS)?.cloudCover).toBe(0.5);
  });

  // Why: a scene moved to yesterday finds no hour in a forecast that starts
  // now, though the other service has it; and it asks for it only once.
  it('asks the service with past hours when the answer in hand has none', async () => {
    const { urls, fetch } = network();
    const { source } = sourceOn(fetch);
    await loaded(source);
    await loaded(source, PLACE, NOON - DAY_MS);
    await loaded(source, PLACE, NOON);
    await loaded(source, PLACE, NOON - DAY_MS);
    expect(urls.map(isMet)).toEqual([true, false]);
  });

  // Why: measured hours often come without a cover; the sky would jump to
  // the fixed one and back every few hours of a timelapse. Beyond 3 hours
  // a neighbour's cover says nothing about the hour.
  it('takes a missing cover from the nearest hour within 3 hours', async () => {
    const yesterday = NOON - DAY_MS;
    const withCover = [yesterday, yesterday + 10 * HOUR_MS];
    const body = brightBody() as { weather: { timestamp: string }[] };
    const { fetch } = network(() => ({
      weather: body.weather.map((hour) =>
        withCover.includes(Date.parse(hour.timestamp))
          ? { ...hour, cloud_cover: hour === body.weather[36] ? 20 : 80 }
          : { ...hour, cloud_cover: null }
      ),
    }));
    const { source } = sourceOn(fetch);
    await loaded(source, PLACE, yesterday);
    const cover = (hours: number) =>
      source.at(PLACE, yesterday + hours * HOUR_MS)?.cloudCover;
    expect([0, 3, 4, 6, 7, 10].map(cover)).toEqual([
      0.2,
      0.2,
      undefined,
      undefined,
      0.8,
      0.8,
    ]);
    // The rest of the hour stays its own.
    const hour = source.at(PLACE, yesterday + 3 * HOUR_MS);
    expect(hour?.atMs).toBe(yesterday + 3 * HOUR_MS);
    expect(source.at(PLACE, yesterday + 3 * HOUR_MS)).toBe(hour);
  });

  // Why: the promise is "the weather there and then"; a caller that asks for
  // two times in a row, and never again, must get both.
  it('looks after a time asked for while a request is on its way', async () => {
    const { urls, fetch } = network();
    const { source } = sourceOn(fetch);
    source.load(PLACE, NOON);
    source.load(PLACE, NOON - DAY_MS);
    await settle();
    expect(urls.map(isMet)).toEqual([true, false]);
    expect(source.at(PLACE, NOON - DAY_MS)?.cloudCover).toBe(0.5);

    const other = network();
    const next = sourceOn(other.fetch).source;
    next.load(PLACE, NOON - 30 * DAY_MS);
    next.load(PLACE, NOON);
    await settle();
    expect(other.urls).toHaveLength(1);
    expect(next.status(PLACE)).toBe('ready');
  });

  // Why: a value that is no place or time must not throw in a frame loop.
  it('ignores a place or a time that is none', async () => {
    const { urls, fetch } = network();
    const { source } = sourceOn(fetch);
    await loaded(source, { lat: Number.NaN, lng: 0 });
    await loaded(source, { lat: 95, lng: 0 });
    await loaded(source, PLACE, Number.NaN);
    expect(urls).toEqual([]);
  });
});

describe('the order of the services', () => {
  // Why: the order is drawn, so the load spreads, and kept, so one player's
  // sky does not change service from visit to visit.
  it('is random over devices and stays on one device', async () => {
    for (const draw of [MET_FIRST, BRIGHT_FIRST]) {
      const store = mapStore();
      const first = network();
      await loaded(sourceOn(first.fetch, store, draw).source);
      expect(isMet(first.urls[0]!)).toBe(draw === MET_FIRST);
      // The next visit would draw the other order.
      const second = network();
      const next = sourceOn(second.fetch, store, 0.99 - draw).source;
      await loaded(next, { lat: 50, lng: 9 });
      expect(isMet(second.urls[0]!)).toBe(draw === MET_FIRST);
    }
  });

  // Why: a hanging service must cost its 5 s and no more, whether or not
  // the fetch heeds the abort.
  it('moves on after the timeout', async () => {
    const urls: string[] = [];
    let signal: AbortSignal | undefined;
    const good = network();
    const fetch: WeatherFetch = (url, init) => {
      urls.push(url);
      if (!isMet(url)) return good.fetch(url, init);
      signal = init.signal;
      return new Promise(() => {});
    };
    const { source, warn } = sourceOn(fetch);
    source.load(PLACE, NOON);
    await vi.advanceTimersByTimeAsync(SERVICE_TIMEOUT_MS - 1);
    expect(urls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(signal?.aborted).toBe(true);
    expect(urls.map(isMet)).toEqual([true, false]);
    expect(source.at(PLACE, NOON)?.origin.service).toBe('bright-sky');
    expect(source.credit(PLACE)?.text).toBe(
      'Weather data: Deutscher Wetterdienst via Bright Sky'
    );
    expect(warn).not.toHaveBeenCalled();
  });

  // Why: an answer without amounts would leave rain unknown for days though
  // the next service knows it.
  it('moves on from an answer without rain amounts, a refusal and a bad body', async () => {
    const good = network();
    const bad: WeatherFetch[] = [
      network(() => brightBody(null)).fetch,
      network(() => ({ detail: 'no' })).fetch,
      () =>
        Promise.resolve({
          ok: false,
          status: 503,
          json: () => Promise.resolve(brightBody()),
        }),
    ];
    for (const refuse of bad) {
      const { source } = sourceOn(
        (url, init) => (isMet(url) ? good : { fetch: refuse }).fetch(url, init),
        null,
        BRIGHT_FIRST
      );
      await loaded(source);
      expect(source.at(PLACE, NOON)?.origin.service).toBe('met-norway');
    }
    expect(good.urls).toHaveLength(bad.length);
  });
});

describe('failing', () => {
  // Why: a phone without a network must not ask on every frame, must say so
  // once only, and must try again by itself later.
  it('rests a place for 10 minutes and warns once', async () => {
    const fetch = vi.fn(offline);
    const { source, warn } = sourceOn(fetch);
    await loaded(source);
    expect(source.status(PLACE)).toBe('failed');
    expect(fetch).toHaveBeenCalledTimes(2);
    nowMs += RETRY_AFTER_MS - 1;
    await loaded(source);
    expect(fetch).toHaveBeenCalledTimes(2);
    nowMs += 1;
    await loaded(source);
    expect(fetch).toHaveBeenCalledTimes(4);
    await loaded(source, FAR);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  // Why: a service asked alone (yesterday) and failing says nothing about
  // the other one, which knows the weather of now.
  it('rests only the service that failed', async () => {
    const good = network();
    const { source } = sourceOn((url, init) =>
      (isMet(url) ? good : { fetch: offline }).fetch(url, init)
    );
    await loaded(source, PLACE, NOON - DAY_MS);
    expect(source.status(PLACE)).toBe('failed');
    await loaded(source, PLACE, NOON);
    expect(good.urls).toHaveLength(1);
    expect(source.status(PLACE)).toBe('ready');
  });
});

describe('refreshing', () => {
  // Why: MET Norway's `Expires` is a few minutes ahead and is the least to
  // wait, not the wish to be asked again: 3 hours hold.
  it('does not ask again before 3 hours, whatever Expires says', async () => {
    const { urls, fetch } = network(undefined, {
      expires: new Date(NOON + 6 * 60_000).toUTCString(),
    });
    const { source } = sourceOn(fetch);
    await loaded(source);
    nowMs = NOON + REFRESH_AFTER_MS - 1;
    await loaded(source);
    expect(urls).toHaveLength(1);
    nowMs += 1;
    await loaded(source);
    expect(urls).toHaveLength(2);
    expect(source.at(PLACE, nowMs)?.origin.fetchedAtMs).toBe(nowMs);
  });

  // Why: at midnight the span asked for grows by a day; that alone must not
  // ask the same service again for an answer of a few minutes ago.
  it('does not ask the same service again for a day that came into reach', async () => {
    nowMs = Date.parse('2026-12-30T23:50Z');
    const { urls, fetch } = network();
    const { source } = sourceOn(fetch);
    await loaded(source, FAR);
    nowMs += 20 * 60_000;
    await loaded(source, FAR, Date.parse('2027-01-06T12:00Z'));
    expect(urls).toHaveLength(1);
  });

  // Why: a service may ask for a longer rest, but a wrong header must not
  // silence the block for good.
  it('waits for a later Expires, for a day at the most', async () => {
    const { urls, fetch } = network(undefined, {
      expires: new Date(NOON + 100 * DAY_MS).toUTCString(),
    });
    const { source } = sourceOn(fetch);
    await loaded(source);
    nowMs = NOON + DAY_MS - 1;
    await loaded(source);
    expect(urls).toHaveLength(1);
    nowMs += 1;
    await loaded(source);
    expect(urls).toHaveLength(2);
  });

  // Why: the old answer is the best there is until, and unless, a newer one
  // comes.
  it('keeps the old answer while and when a refresh fails', async () => {
    let fetch = network().fetch;
    const { source } = sourceOn((url, init) => fetch(url, init));
    await loaded(source);
    nowMs = NOON + 4 * HOUR_MS;
    fetch = offline;
    source.load(PLACE, nowMs);
    expect(source.status(PLACE)).toBe('ready');
    await settle();
    expect(source.status(PLACE)).toBe('ready');
    expect(source.at(PLACE, nowMs)?.origin.fetchedAtMs).toBe(NOON);
  });
});

describe('storing', () => {
  // Why: this is the promise the block is built for: loaded at home, used
  // outdoors without a network. Rain counts for a day, the clouds longer.
  it('works offline on what an earlier visit stored', async () => {
    const store = mapStore();
    await loaded(sourceOn(network().fetch, store).source);
    nowMs = NOON + 20 * HOUR_MS;
    const { source } = sourceOn(offline, store);
    await loaded(source);
    expect(source.status(PLACE)).toBe('ready');
    expect(weatherState(source.at(PLACE, nowMs)!)).toBe('rain');
    const dayOn = source.at(PLACE, NOON + DAY_MS)!;
    expect(dayOn.rainMmPerH).toBe(1);
    const later = source.at(PLACE, NOON + DAY_MS + HOUR_MS)!;
    expect(later.cloudCover).toBe(1);
    expect(dayOn.fogFraction).toBe(1);
    expect(later.fogFraction).toBeUndefined();
    expect(later.rainMmPerH).toBeUndefined();
    expect(weatherState(later)).toBe('unknown');
    expect(source.at(PLACE, NOON + 5 * DAY_MS)?.cloudCover).toBe(1);
  });

  // Why: fog and visibility are as short-lived as rain.
  it('forgets visibility and snow after a day too', async () => {
    const { source } = sourceOn(network().fetch, null, BRIGHT_FIRST);
    await loaded(source);
    expect(source.at(PLACE, NOON + DAY_MS)?.visibilityM).toBe(800);
    const later = source.at(PLACE, NOON + DAY_MS + HOUR_MS)!;
    expect(later.visibilityM).toBeUndefined();
    expect(later.snowMmPerH).toBeUndefined();
    expect(later.cloudCover).toBe(0.5);
  });

  // Why: a weak network answers neither yes nor no; the stored weather must
  // be on screen at once, not after the timeouts.
  it('announces the stored answer while a request never settles', async () => {
    const store = mapStore();
    await loaded(sourceOn(network().fetch, store).source);
    nowMs = NOON + 5 * HOUR_MS;
    const fetch = vi.fn(silent);
    const { source } = sourceOn(fetch, store);
    const seen: unknown[] = [];
    source.subscribe(() => seen.push(source.at(PLACE, nowMs)?.cloudCover));
    await loaded(source);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(seen).toEqual([1]);
    expect(source.status(PLACE)).toBe('ready');
  });

  // Why: a reload within 3 hours is the common case and must cost nothing.
  it('asks nothing for a stored answer that is fresh', async () => {
    const store = mapStore();
    await loaded(sourceOn(network().fetch, store).source);
    const { urls, fetch } = network();
    await loaded(sourceOn(fetch, store).source);
    expect(urls).toEqual([]);
  });

  // Why: two open pages are one user to a service: what one page has
  // fetched, the other takes from the storage.
  it('takes a newer answer another page stored instead of asking', async () => {
    const store = mapStore();
    const mine = network();
    const { source } = sourceOn(mine.fetch, store);
    await loaded(source);
    const other = network();
    const second = sourceOn(other.fetch, store).source;
    await loaded(second);
    nowMs = NOON + 4 * HOUR_MS;
    await loaded(second);
    nowMs += 60_000;
    await loaded(source);
    expect(other.urls).toHaveLength(1);
    expect(mine.urls).toHaveLength(1);
    expect(source.at(PLACE, nowMs)?.origin.fetchedAtMs).toBe(
      NOON + 4 * HOUR_MS
    );
  });

  // Why: only the rounded place may stay on the device.
  it('stores the rounded place only', async () => {
    const store = mapStore();
    await loaded(sourceOn(network().fetch, store).source);
    expect([...store.map.keys()].sort()).toEqual([
      'order',
      'place:47,7.8',
      'recent',
    ]);
    expect(JSON.stringify([...store.map])).not.toMatch(/46\.98|7\.77/);
  });

  // Why: a record of another format, or a damaged one, must not reach the
  // sky; it is replaced by the next answer.
  it('ignores a record that does not check out and replaces it', async () => {
    const good = mapStore();
    await loaded(sourceOn(network().fetch, good).source);
    const record = good.map.get('place:47,7.8') as Record<string, unknown>;
    for (const bad of [
      'x',
      { ...record, format: 2 },
      { ...record, service: 'other' },
      { ...record, hours: 'x' },
      { ...record, hours: [{ atMs: 'x' }] },
      { ...record, fetchedAtMs: NOON + 1 },
    ]) {
      const store = mapStore(new Map([['place:47,7.8', bad]]));
      const { urls, fetch } = network();
      await loaded(sourceOn(fetch, store).source);
      expect(urls).toHaveLength(1);
      expect(store.map.get('place:47,7.8')).toEqual(record);
    }
  });

  // Why: the bound keeps the storage small; the places in use must stay.
  it('keeps 50 places, the longest unused going first', async () => {
    const store = mapStore();
    const { source } = sourceOn(network().fetch, store);
    const place = (i: number) => ({ lat: 40 + i / 10, lng: 0 });
    for (let i = 0; i < MAX_PLACES; i++) await loaded(source, place(i));
    // Used again on a new visit, so the second is now the oldest.
    await loaded(sourceOn(network().fetch, store).source, place(0));
    await loaded(source, place(MAX_PLACES));
    const kept = [...store.map.keys()].filter((k) => k.startsWith('place:'));
    expect(kept).toHaveLength(MAX_PLACES);
    expect(kept).toContain('place:40,0');
    expect(kept).not.toContain('place:40.1,0');
    expect(kept).toContain('place:45,0');
  });

  // Why: a private window or a full disk must not cost the weather, and
  // must not reach the user as an error.
  it('works without storage and with one that fails', async () => {
    const no = (): Promise<never> => Promise.reject(new Error('no storage'));
    const broken = { get: no, put: no, delete: no, keys: no };
    for (const store of [null, broken]) {
      const { source, warn } = sourceOn(network().fetch, store);
      await loaded(source);
      expect(source.status(PLACE)).toBe('ready');
      expect(warn).not.toHaveBeenCalled();
    }
  });

  // Why: a slow storage must not put yesterday's weather over the answer a
  // service has just given.
  it('keeps a new answer when the stored one comes late', async () => {
    const store = mapStore();
    await loaded(sourceOn(network().fetch, store).source);
    nowMs = NOON + 5 * HOUR_MS;
    const slow: KeyValueStore = {
      ...store,
      get: (key) =>
        new Promise((resolve) => {
          const then = store.map.get(key);
          setTimeout(
            () => resolve(then),
            key.startsWith('place:') ? 2 * STORAGE_TIMEOUT_MS : 0
          );
        }),
    };
    const { source } = sourceOn(network().fetch, slow);
    source.load(PLACE, nowMs);
    await vi.advanceTimersByTimeAsync(3 * STORAGE_TIMEOUT_MS);
    expect(source.at(PLACE, nowMs)?.origin.fetchedAtMs).toBeGreaterThan(NOON);
  });

  // Why: a storage that never answers (another tab holds it) must hold a
  // request up for a moment only.
  it('goes on without a storage that is silent', async () => {
    const never = (): Promise<never> => new Promise(() => {});
    const store = { get: never, put: never, delete: never, keys: never };
    const { source } = sourceOn(network().fetch, store);
    source.load(PLACE, NOON);
    await vi.advanceTimersByTimeAsync(2 * STORAGE_TIMEOUT_MS);
    expect(source.status(PLACE)).toBe('ready');
  });
});
