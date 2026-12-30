/**
 * What the weather block keeps on the device: the last answer of up to 50
 * rounded places and the order in which this device asks the services.
 * Nothing here ever rejects: a storage that is missing, full, broken or
 * silent costs the memory, never the weather.
 *
 * @see weather-memory.ts.md
 */

import type { KeyValueStore } from '../storage/key-value-db.js';
import { isJsonObject } from '../utils/json-guards.js';
import { checkedAnswer } from './weather-answer.js';
import type { WeatherAnswer, WeatherServiceId } from './weather-types.js';
import { within } from '../utils/within.js';

/** The most places kept; the longest unused goes first. */
export const MAX_PLACES = 50;
/** The record's format; another one is ignored and replaced. */
const RECORD_FORMAT = 1;
/** How long the storage may hold up a request, ms. */
export const STORAGE_TIMEOUT_MS = 2000;

const ORDER_KEY = 'order';
/** The places' keys, the last used first. */
const RECENT_KEY = 'recent';
const PLACE_PREFIX = 'place:';

export interface WeatherMemory {
  /** This device's order of the services, drawn once. */
  order(): Promise<readonly WeatherServiceId[]>;
  /** The stored answer for a place, counted as used now. */
  read(place: string, nowMs: number): Promise<WeatherAnswer | undefined>;
  write(place: string, answer: WeatherAnswer): Promise<void>;
}

/** A random order (Fisher-Yates), `random` giving [0, 1). */
function shuffled<T>(items: readonly T[], random: () => number): T[] {
  const left = [...items];
  const drawn: T[] = [];
  while (left.length > 0) {
    drawn.push(...left.splice(Math.floor(random() * left.length), 1));
  }
  return drawn;
}

export function createWeatherMemory(
  store: KeyValueStore | null,
  services: readonly WeatherServiceId[],
  random: () => number
): WeatherMemory {
  let queue: Promise<void> = Promise.resolve();
  let order: Promise<readonly WeatherServiceId[]> | undefined;

  /** One change of the store after another; a failed one is dropped. */
  const change = (
    op: (store: KeyValueStore) => Promise<void>
  ): Promise<void> => {
    if (store !== null) {
      queue = queue.then(() => op(store)).catch(() => undefined);
    }
    return queue;
  };

  /** Puts a place first among the used ones and drops those past the bound. */
  const touch = async (kept: KeyValueStore, key: string): Promise<void> => {
    const present = (await kept.keys()).filter((k) =>
      k.startsWith(PLACE_PREFIX)
    );
    const stored = await kept.get(RECENT_KEY);
    const recent = (Array.isArray(stored) ? (stored as unknown[]) : []).filter(
      (k): k is string => typeof k === 'string' && present.includes(k)
    );
    // The keys themselves last, so a lost list still bounds the store.
    const all = [...new Set([key, ...recent, ...present])];
    for (const old of all.slice(MAX_PLACES)) await kept.delete(old);
    await kept.put(RECENT_KEY, all.slice(0, MAX_PLACES));
  };

  const drawOrder = async (): Promise<readonly WeatherServiceId[]> => {
    const drawn = shuffled(services, random);
    if (store === null) return drawn;
    let stored: unknown;
    try {
      stored = await within(store.get(ORDER_KEY), STORAGE_TIMEOUT_MS, () => {
        throw new Error('the storage is silent');
      });
    } catch {
      // It may hold an order: this page's draw does not replace it.
      return drawn;
    }
    if (
      Array.isArray(stored) &&
      stored.length === services.length &&
      services.every((id) => (stored as unknown[]).includes(id))
    ) {
      return stored as WeatherServiceId[];
    }
    void change((kept) => kept.put(ORDER_KEY, drawn));
    return drawn;
  };

  return {
    order: () => (order ??= drawOrder()),
    read: async (place, nowMs) => {
      if (store === null) return undefined;
      const key = PLACE_PREFIX + place;
      try {
        const raw = await store.get(key);
        if (!isJsonObject(raw) || raw['format'] !== RECORD_FORMAT) {
          return undefined;
        }
        const answer = checkedAnswer(raw, services, nowMs);
        if (answer !== undefined) void change((kept) => touch(kept, key));
        return answer;
      } catch {
        return undefined;
      }
    },
    write: (place, answer) => {
      const key = PLACE_PREFIX + place;
      return change(async (kept) => {
        await kept.put(key, { format: RECORD_FORMAT, ...answer });
        await touch(kept, key);
      });
    },
  };
}
