/**
 * Asks again for the map cell the user stands in while it is missing.
 *
 * WHY. The map servers refuse requests under load. An update asks for the
 * user's own cell, and when it was refused nothing else did, so a user who
 * stayed in place looked at an empty city for good.
 *
 * SLOWLY, ON PURPOSE. The fallback servers are run by volunteers and a cell is
 * tens of megabytes: 30 s after the last refusal, then twice as long each time
 * up to 5 minutes, one request at a time. It does not give up as the
 * neighbours' tries do (`ring-prefetch.ts`), because without this cell there
 * is no city at all.
 *
 * IN THE WORKER, so a try is one background request and not a refresh of the
 * page, which would score and draw an empty place again each time. The page
 * hears only of the arrival; its refresh then reads the cell from the cache.
 * The waits end with the worker, which the browser ends with the page.
 *
 * @see own-cell-retry.ts.md
 */

import { backoffDelayMs, sleep } from "osm-h3";

const FIRST_WAIT_MS = 30_000;
const LONGEST_WAIT_MS = 5 * 60_000;

/** The wait before the next try, after `tried` tries for this cell. */
function waitMs(tried: number): number {
  return backoffDelayMs(tried, {
    baseDelayMs: FIRST_WAIT_MS,
    maxDelayMs: LONGEST_WAIT_MS,
    // THE WHOLE WAIT, not a random part of it: the jitter could ask again
    // after a second, and 30 s is the least these servers are given.
    random: () => 1,
  });
}

export interface OwnCellRetry {
  /** An update for the user in `cell` starts; it asks for the cell itself. */
  follow(cell: string): void;
  /** The last running update ended: waits for the next try if one is due. */
  updatesDone(): void;
}

export function createOwnCellRetry(options: {
  /** Fetches a cell into the cache. */
  readonly fetchTile: (cell: string, signal: AbortSignal) => Promise<unknown>;
  /** Whether the index holds a cell. */
  readonly hasTile: (cell: string) => boolean;
  /** Whether an update of the user's runs now. */
  readonly updating: () => boolean;
  /** The missing cell can be had now: the page should refresh. */
  readonly arrived: () => void;
}): OwnCellRetry {
  const { fetchTile, hasTile, updating, arrived } = options;
  let cell: string | undefined;
  /** Tries made for `cell`. */
  let tried = 0;
  /** The wait or the request that runs now. */
  let running:
    { readonly stop: AbortController; fetching: boolean } | undefined;
  /** The cell came, and no update has ended since. */
  let came = false;

  function stop(): void {
    running?.stop.abort();
    running = undefined;
  }

  async function tryAfterWait(missing: string): Promise<void> {
    const own = { stop: new AbortController(), fetching: false };
    const { signal } = own.stop;
    running = own;
    let here = false;
    try {
      await sleep(waitMs(tried), signal);
      // A quest search loads cells too, and then only the page lacks it.
      if (!hasTile(missing)) {
        own.fetching = true;
        tried += 1;
        await fetchTile(missing, signal);
      }
      here = true;
    } catch {
      // Refused, or stopped below.
    }
    if (signal.aborted) return;
    running = undefined;
    came = here;
    if (!updating()) next();
  }

  function next(): void {
    if (came) {
      came = false;
      arrived();
    } else if (cell !== undefined && running === undefined) {
      void tryAfterWait(cell);
    }
  }

  return {
    follow(now) {
      if (now !== cell) {
        stop();
        cell = now;
        tried = 0;
        came = false;
      } else if (running?.fetching === false) stop();
    },
    updatesDone() {
      if (cell !== undefined && hasTile(cell)) {
        stop();
        came = false;
      } else next();
    },
  };
}
