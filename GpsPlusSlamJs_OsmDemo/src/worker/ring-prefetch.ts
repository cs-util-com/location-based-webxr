/**
 * The neighbour ring's background fetches: the prefetch queue that fills the
 * ring, and the second chance of a cell whose fetch failed or was dropped by
 * a move and is wanted again.
 *
 * ASKED FOR AGAIN WITHOUT A MOVE. The public map servers refuse requests
 * under load, and a refused neighbour cell would otherwise stay empty ground
 * until the user moved to another cell. A failed cell is fetched again after
 * a pause, through the same queue, so it is still one request at a time and
 * never one ahead of the user's own.
 *
 * AND THEN GIVEN UP. The servers are donated and a cell is tens of
 * megabytes: three more tries with a growing pause, then nothing until the
 * ring centres on another cell. The cell counts as failed all the while, so
 * the ring's "settled" does not wait for a try that may never succeed.
 *
 * @see ring-prefetch.ts.md
 */

import type { OsmTileResult } from "osm-h3";

import { createPrefetchQueue, type PrefetchQueue } from "./prefetch-queue.js";
import { ringPrefetchFetch, type RingCells } from "./ring-cells.js";

/** The pause before each further try of a failed cell. */
export const RING_RETRY_PAUSES_MS: readonly number[] = [
  30_000, 60_000, 120_000,
];

export interface RingPrefetch {
  /** The queue the worker's updates steer, as without the ring. */
  readonly queue: PrefetchQueue;
  /** The last running update ended: a try that came due meanwhile starts. */
  updatesDone(): void;
}

export function createRingPrefetch(options: {
  readonly fetchTile: (
    tile: string,
    signal: AbortSignal,
  ) => Promise<OsmTileResult>;
  readonly ring: RingCells;
  /** Whether the index holds a tile. */
  readonly hasTile: (tile: string) => boolean;
  /** The ring took a cell in or noted it failed. */
  readonly changed: () => void;
  /** Whether an update of the user's runs now. */
  readonly updating: () => boolean;
  /** Runs `run` once, `ms` from now. */
  readonly schedule: (run: () => void, ms: number) => void;
}): RingPrefetch {
  const { fetchTile, ring, hasTile, changed, updating, schedule } = options;
  /** Further tries made per cell, at the ring's present centre. */
  const tries = new Map<string, number>();
  let visit = ring.visit;
  let owed = false;

  const queue = createPrefetchQueue({
    // The warmed tile is also KEPT, so the ring is drawn from the one fetch
    // the prefetch makes anyway.
    fetchTile: ringPrefetchFetch(fetchTile, ring, {
      changed,
      refused: retryLater,
      // AFTER this fetch has settled: until then the queue counts the cell
      // as being had and would not take it.
      dropped: () => schedule(refill, 0),
    }),
    isLoaded: (tile) => hasTile(tile) || ring.holds(tile),
  });

  /**
   * States the ring's wanted cells to the queue anew, unless an update will.
   *
   * THE NEIGHBOURS ONLY. A cell the index does not hold is the update's to
   * ask for, and a server that refused it must not be asked again with every
   * neighbour's try. The one exception is its fetch already running: the
   * queue would abort it if the list left it out.
   */
  function refill(): void {
    owed = updating();
    if (owed || ring.position === undefined) return;
    queue.replace(
      ring
        .follow(ring.position, hasTile)
        .filter((tile) => ring.wants(tile) || tile === queue.inFlight),
    );
  }

  function retryLater(tile: string): void {
    if (visit !== ring.visit) {
      visit = ring.visit;
      tries.clear();
    }
    const tried = tries.get(tile) ?? 0;
    const pause = RING_RETRY_PAUSES_MS[tried];
    if (pause === undefined) return;
    tries.set(tile, tried + 1);
    const failedAt = ring.visit;
    schedule(() => {
      // The ring has centred elsewhere since, even if it is back by now: its
      // cells were asked for anew then.
      if (ring.visit !== failedAt) return;
      if (ring.retry(tile)) refill();
    }, pause);
  }

  return {
    queue,
    updatesDone() {
      if (owed) refill();
    },
  };
}
