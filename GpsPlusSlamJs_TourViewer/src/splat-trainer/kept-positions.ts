/**
 * The photo positions this browser calculated before, by recording: the text
 * of `ar/photo-positions-file`, in IndexedDB. The 20 recordings used last are
 * kept.
 *
 * @see kept-positions.ts.md
 */

import type { KeyValueStore } from "gps-plus-slam-app-framework/storage/key-value-db";

export interface KeptPositions {
  /** The text kept for this recording, or null. */
  recall(recordingKey: string): Promise<string | null>;
  keep(recordingKey: string, text: string): Promise<void>;
}

const MOST = 20;
/** The entry with the keys in the order of their last use, newest first. No
 *  recording's key starts like this. */
const ORDER = "order";
/** Reading or writing a few hundred kilobytes takes milliseconds. */
const LIMIT_MS = 5000;

/** `work`, or a refusal once it took too long. */
async function inTime<T>(work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error("the browser's storage does not answer")),
          LIMIT_MS,
        );
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/** Puts `key` first in the order, and lets go of what is past the limit. */
async function use(db: KeyValueStore, key: string): Promise<void> {
  const noted: unknown = await db.get(ORDER);
  const held = (await db.keys()).filter((k) => k !== ORDER);
  const list: readonly unknown[] = Array.isArray(noted) ? noted : [];
  const known = held
    .filter((k) => list.includes(k))
    .sort((a, b) => list.indexOf(a) - list.indexOf(b));
  // What the list does not name (another tab wrote it) counts as the oldest.
  const order = [...new Set([key, ...known, ...held])];
  for (const old of order.slice(MOST)) await db.delete(old);
  await db.put(ORDER, order.slice(0, MOST));
}

/** Over `db`, null where the browser has none. Both calls reject when the
 *  storage is missing, full, broken or silent; the caller calculates then. */
export function createKeptPositions(db: KeyValueStore | null): KeptPositions {
  const open = (): KeyValueStore => {
    if (db === null) throw new Error("the browser has no storage");
    return db;
  };
  return {
    async recall(key) {
      const store = open();
      const text = await inTime(store.get(key));
      if (typeof text !== "string") return null;
      // It was read; that its use is not noted costs it its place at most.
      await inTime(use(store, key)).catch(() => undefined);
      return text;
    },
    async keep(key, text) {
      const store = open();
      await inTime(store.put(key, text).then(() => use(store, key)));
    },
  };
}
