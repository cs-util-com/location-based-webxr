/**
 * Work that waits for the forests to stop loading: run at once when they
 * are `ready` or `off`, else at the layer's next state that is not
 * `loading`. The boot orbit (`orbit=<seconds>`) waits here so its frames
 * time the drawing rather than the tiles arriving; ending the wait on `off`
 * too means a load that ends with the forests switched off (by the user,
 * or by a tile failure reverting the switch) cannot hold it forever.
 *
 * @see forest-settled.ts.md
 */

import type { ForestLayerState } from "./forest-layer.js";

/** A queue the page feeds with the forest layer's state changes. */
export interface ForestSettledQueue {
  /** Runs `run` now if `state` is settled, else at the next settled state. */
  whenSettled(state: ForestLayerState, run: () => void): void;
  /** The layer's new state; a settled one runs and empties the queue. */
  notify(state: ForestLayerState): void;
}

export function createForestSettledQueue(): ForestSettledQueue {
  const waiting: (() => void)[] = [];
  return {
    whenSettled(state, run) {
      if (state === "loading") waiting.push(run);
      else run();
    },
    notify(state) {
      if (state === "loading") return;
      for (const run of waiting.splice(0)) run();
    },
  };
}
