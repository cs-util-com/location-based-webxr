/**
 * Runs a long build in pieces, with the worker's other messages answered in
 * between.
 *
 * The worker has one thread. A message that arrives during a build waits until
 * the thread is free, and the one that says "stop this build" waits with it.
 *
 * @see in-pieces.ts.md
 */

import type { Steps } from "osm-h3";

/**
 * How long a piece may last before the next rest, ms. A RESTED BUILD RUNS
 * SLOWER, and by more than its rests last: in Chromium on a desktop the seven
 * cells of a big city took a tenth longer with a rest every 40 ms, and at this
 * value about as long as without any. The longest single steps are of this
 * order too, so a shorter piece would answer a tap hardly sooner.
 */
export const PIECE_MS = 250;

export async function inPieces<T>(
  steps: Steps<T>,
  options: {
    /** Aborted when nobody wants the result any more. */
    readonly signal: AbortSignal;
    /** Resolves after the messages that wait now have been handled. */
    readonly rest: () => Promise<void>;
    readonly now: () => number;
    /** How long a piece may last, ms. {@link PIECE_MS} when left out. */
    readonly pieceMs?: number;
  },
): Promise<T> {
  const pieceMs = options.pieceMs ?? PIECE_MS;
  let since = options.now();
  for (;;) {
    const step = steps.next();
    if (step.done === true) return step.value;
    if (options.now() - since < pieceMs) continue;
    await options.rest();
    // BEFORE THE NEXT STEP: whoever ended this build may have started another,
    // and the two must not take turns.
    options.signal.throwIfAborted();
    since = options.now();
  }
}
