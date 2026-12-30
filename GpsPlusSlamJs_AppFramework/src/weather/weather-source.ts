/**
 * The weather of a place and an hour, from whichever service answers: asks
 * for it, keeps it on the device, and gives it from memory at once.
 *
 * NOTHING WAITS. `load` starts the work and returns; the stored answer is
 * announced before any request goes out, so a weak or missing network never
 * hides weather that is already here.
 *
 * FEW REQUESTS, AND LITTLE IN THEM. A service learns the place rounded to
 * 0.1 degree; an answer is asked for again after 3 hours at the earliest;
 * nothing is asked for a time no service can cover.
 *
 * @see weather-source.ts.md
 */

import type { KeyValueStore } from '../storage/key-value-db.js';
import { BRIGHT_SKY } from './bright-sky.js';
import { MET_NORWAY } from './met-norway.js';
import {
  checkedExpiry,
  hourAt,
  hoursBetween,
  knowsRain,
} from './weather-answer.js';
import { createWeatherMemory, STORAGE_TIMEOUT_MS } from './weather-memory.js';
import {
  HOUR_MS,
  roundedPlace,
  type WeatherAnswer,
  type WeatherCredit,
  type WeatherHour,
  type WeatherPlace,
  type WeatherService,
  type WeatherServiceId,
  type WeatherWindow,
} from './weather-types.js';
import { within } from '../utils/within.js';

/** How long one service may take, its body included, ms. */
export const SERVICE_TIMEOUT_MS = 5000;
/** The youngest an answer is asked for again, ms. */
export const REFRESH_AFTER_MS = 3 * HOUR_MS;
/** How long a service that failed for a place is not asked for it again, ms. */
export const RETRY_AFTER_MS = 600_000;

const SERVICES: readonly WeatherService[] = [MET_NORWAY, BRIGHT_SKY];
const SERVICE_IDS = SERVICES.map((service) => service.id);

/** The fetch the page hands in (the network boundary the tests replace). */
export type WeatherFetch = (
  url: string,
  init: { readonly signal: AbortSignal }
) => Promise<{
  readonly ok: boolean;
  readonly status: number;
  /** `Expires` may be hidden from a page of another origin. */
  readonly headers?: { get(name: string): string | null };
  json(): Promise<unknown>;
}>;

export interface WeatherSourceOptions {
  readonly fetch: WeatherFetch;
  /** Where answers stay between visits; null works from memory alone. */
  readonly store: KeyValueStore | null;
  /** Draws this device's order of the services, [0, 1). */
  readonly random: () => number;
  /** `Date.now` by default. */
  readonly now?: () => number;
  /** The one report that every service failed; `console.warn` by default. */
  readonly warn?: (message: string) => void;
}

/**
 * What is known of a place: `idle` (nothing asked, nothing stored),
 * `loading` (the first answer is on its way), `ready` (an answer is here,
 * also while a newer one is on its way or failed), `failed`.
 */
export type WeatherStatus = 'idle' | 'loading' | 'ready' | 'failed';

export interface WeatherSource {
  /** Tells of a new answer or status; returns the unsubscribe. */
  subscribe(listener: () => void): () => void;
  /** Sees to it that the weather there and then is known; never throws. */
  load(place: WeatherPlace, atMs: number): void;
  /** The weather there and then, from memory; the same object for the same hour. */
  at(place: WeatherPlace, atMs: number): WeatherHour | undefined;
  /** The known hours with a stamp in [fromMs, toMs]; never a request. */
  range(
    place: WeatherPlace,
    fromMs: number,
    toMs: number
  ): readonly WeatherHour[];
  /** The credit of the answer in use, one object per service. */
  credit(place: WeatherPlace): WeatherCredit | undefined;
  status(place: WeatherPlace): WeatherStatus;
}

interface PlaceState {
  answer?: WeatherAnswer;
  /** The storage was looked into. */
  restored: boolean;
  /** A `load` is at work; others for the same place join it. */
  busy: boolean;
  /** The last time asked for while one was at work; looked at after it. */
  nextAtMs?: number;
  /** When each service last failed for this place. */
  readonly failedAtMs: Map<WeatherServiceId, number>;
}

function placeKey(place: WeatherPlace): string {
  return `${place.lat},${place.lng}`;
}

function inWindow({ startMs, endMs }: WeatherWindow, atMs: number): boolean {
  return atMs >= startMs && atMs < endMs;
}

function isFresh(answer: WeatherAnswer, nowMs: number): boolean {
  return (
    nowMs - answer.fetchedAtMs < REFRESH_AFTER_MS ||
    nowMs < (answer.expiresAtMs ?? 0)
  );
}

/** The services worth asking for an instant, given the answer in hand. */
function worthAsking(
  place: WeatherPlace,
  atMs: number,
  nowMs: number,
  answer: WeatherAnswer | undefined
): readonly WeatherService[] {
  const fresh =
    answer !== undefined && isFresh(answer, nowMs)
      ? SERVICES.find(({ id }) => id === answer.service)
      : undefined;
  if (
    answer !== undefined &&
    fresh !== undefined &&
    inWindow(fresh.window(answer.fetchedAtMs), atMs)
  ) {
    return [];
  }
  return SERVICES.filter(
    (service) =>
      service !== fresh &&
      service.covers(place) &&
      inWindow(service.window(nowMs), atMs)
  );
}

/** One service's answer. Rejects for a refusal, a useless body or no rain. */
async function ask(
  fetch: WeatherFetch,
  service: WeatherService,
  place: WeatherPlace,
  nowMs: number,
  signal: AbortSignal
): Promise<WeatherAnswer> {
  const response = await fetch(service.requestUrl(place, nowMs), { signal });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const { startMs, endMs } = service.window(nowMs);
  const hours = service
    .parse(await response.json(), place)
    .filter(({ atMs }) => atMs >= startMs && atMs <= endMs);
  if (!knowsRain(hours)) throw new Error('no hour with an amount of rain');
  return {
    service: service.id,
    fetchedAtMs: nowMs,
    ...checkedExpiry(Date.parse(response.headers?.get('expires') ?? ''), nowMs),
    hours,
  };
}

/** {@link ask}, given up after {@link SERVICE_TIMEOUT_MS}. */
function askInTime(
  fetch: WeatherFetch,
  service: WeatherService,
  place: WeatherPlace,
  nowMs: number
): Promise<WeatherAnswer> {
  const controller = new AbortController();
  return within(
    ask(fetch, service, place, nowMs, controller.signal),
    SERVICE_TIMEOUT_MS,
    () => {
      controller.abort();
      throw new Error('no answer in time');
    }
  );
}

export function createWeatherSource(
  options: WeatherSourceOptions
): WeatherSource {
  const now = options.now ?? Date.now;
  const warn =
    options.warn ??
    ((message: string) => {
      // eslint-disable-next-line no-console -- the one report of failed services
      console.warn(message);
    });
  const memory = createWeatherMemory(
    options.store,
    SERVICE_IDS,
    options.random
  );
  const listeners = new Set<() => void>();
  const places = new Map<string, PlaceState>();
  let warned = false;

  const announce = (): void => {
    for (const listener of [...listeners]) listener();
  };

  const stateOf = (place: WeatherPlace): PlaceState | undefined => {
    const rounded = roundedPlace(place);
    return rounded === undefined ? undefined : places.get(placeKey(rounded));
  };

  /**
   * Puts the stored answer in memory when it is newer than the one there
   * (another page may have stored it); waits for it only so long.
   */
  const restore = async (key: string, state: PlaceState): Promise<void> => {
    const stored = memory.read(key, now()).then((answer) => {
      // Also when it comes late, unless a service was faster.
      const known = state.answer?.fetchedAtMs ?? -Infinity;
      if (answer === undefined || answer.fetchedAtMs <= known) return;
      state.answer = answer;
      announce();
    });
    await within(stored, STORAGE_TIMEOUT_MS, () => undefined);
    state.restored = true;
  };

  /** Asks one service after the other; the first good answer is kept. */
  const refresh = async (
    place: WeatherPlace,
    state: PlaceState,
    services: readonly WeatherService[]
  ): Promise<void> => {
    const failures: string[] = [];
    for (const id of await memory.order()) {
      const service = services.find((s) => s.id === id);
      if (service === undefined) continue;
      try {
        const answer = await askInTime(options.fetch, service, place, now());
        state.answer = answer;
        state.failedAtMs.delete(id);
        void memory.write(placeKey(place), answer);
        return;
      } catch (error) {
        state.failedAtMs.set(id, now());
        failures.push(
          `${id}: ${error instanceof Error ? error.message : String(error)}`
        );
      }
    }
    if (warned) return;
    warned = true;
    warn(`no new weather (${failures.join('; ')})`);
  };

  /** The services to ask now, without those that failed a moment ago. */
  const due = (
    place: WeatherPlace,
    state: PlaceState,
    atMs: number
  ): readonly WeatherService[] => {
    const nowMs = now();
    return worthAsking(place, atMs, nowMs, state.answer).filter(
      ({ id }) =>
        nowMs - (state.failedAtMs.get(id) ?? -Infinity) >= RETRY_AFTER_MS
    );
  };

  /** Sees to one time: the storage first, then the services still due. */
  const lookAfter = async (
    place: WeatherPlace,
    state: PlaceState,
    atMs: number
  ): Promise<void> => {
    if (!state.restored || due(place, state, atMs).length > 0) {
      await restore(placeKey(place), state);
    }
    const services = due(place, state, atMs);
    if (services.length > 0) await refresh(place, state, services);
  };

  const work = async (
    place: WeatherPlace,
    state: PlaceState,
    atMs: number
  ): Promise<void> => {
    try {
      await lookAfter(place, state, atMs);
      while (state.nextAtMs !== undefined) {
        const next = state.nextAtMs;
        delete state.nextAtMs;
        if (due(place, state, next).length === 0) continue;
        // The first time's answer does not wait for the second's.
        announce();
        await lookAfter(place, state, next);
      }
    } finally {
      state.busy = false;
    }
    announce();
  };

  return {
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    load: (place, atMs) => {
      const rounded = roundedPlace(place);
      if (rounded === undefined || !Number.isFinite(atMs)) return;
      const key = placeKey(rounded);
      const state: PlaceState = places.get(key) ?? {
        restored: false,
        busy: false,
        failedAtMs: new Map(),
      };
      places.set(key, state);
      if (state.busy) {
        state.nextAtMs = atMs;
        return;
      }
      if (state.restored && due(rounded, state, atMs).length === 0) return;
      state.busy = true;
      void work(rounded, state, atMs);
    },
    at: (place, atMs) => {
      const answer = stateOf(place)?.answer;
      return answer === undefined ? undefined : hourAt(answer, atMs);
    },
    range: (place, fromMs, toMs) => {
      const answer = stateOf(place)?.answer;
      return answer === undefined ? [] : hoursBetween(answer, fromMs, toMs);
    },
    credit: (place) => {
      const id = stateOf(place)?.answer?.service;
      return SERVICES.find((service) => service.id === id)?.credit;
    },
    status: (place) => {
      const state = stateOf(place);
      if (state === undefined) return 'idle';
      if (state.answer !== undefined) return 'ready';
      if (state.busy) return 'loading';
      return state.failedAtMs.size === 0 ? 'idle' : 'failed';
    },
  };
}
