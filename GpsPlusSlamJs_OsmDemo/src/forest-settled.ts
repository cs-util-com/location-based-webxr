/**
 * Work that waits for the forests to be drawn: run at once when they are
 * settled, else at the layer's next settled state. Settled is `off`, or
 * `ready` with tiles drawn or none pending. The boot orbit
 * (`orbit=<seconds>`) waits here so its frames time the drawing rather than
 * the tiles arriving.
 *
 * - `ready` with nothing drawn and tiles pending is not settled: every tile
 *   still waits for a cell to load, and they are built and uploaded later.
 * - `ready` with tiles drawn is settled even if some stay pending: a tile
 *   over a cell the user never reached stays pending for good.
 * - `off` ends the wait too, so a load that ends with the forests switched
 *   off (by the user, or by a tile failure reverting the switch) cannot
 *   hold it forever.
 *
 * @see forest-settled.ts.md
 */

import type { ForestLayerCounts, ForestLayerState } from "./forest-layer.js";

/** The forest layer's state with its tiles held and pending. */
export interface ForestProgress extends ForestLayerCounts {
  readonly state: ForestLayerState;
}

/** A queue the page feeds with the forest layer's state changes. */
export interface ForestSettledQueue {
  /** Runs `run` now if `progress` is settled, else at the next settled one. */
  whenSettled(progress: ForestProgress, run: () => void): void;
  /** The layer's new progress; a settled one runs and empties the queue. */
  notify(progress: ForestProgress): void;
}

function settled({ state, tiles, pending }: ForestProgress): boolean {
  if (state === "off") return true;
  if (state === "loading") return false;
  return tiles > 0 || pending === 0;
}

export function createForestSettledQueue(): ForestSettledQueue {
  const waiting: (() => void)[] = [];
  return {
    whenSettled(progress, run) {
      if (settled(progress)) run();
      else waiting.push(run);
    },
    notify(progress) {
      if (!settled(progress)) return;
      for (const run of waiting.splice(0)) run();
    },
  };
}
