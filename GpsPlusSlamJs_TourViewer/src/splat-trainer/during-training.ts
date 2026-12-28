/**
 * Runs something for as long as the splat trainer page trains: the screen
 * wake lock and the run's log start when a stretch starts training and
 * end when none does. It follows the page's state alone, so every way a
 * run ends (the last stretch, a stop, a failure, the page being left)
 * ends it too.
 *
 * @see during-training.ts.md
 */

import type { TrainerPageState } from "./trainer-page-slice.js";

/** Why the training ended: every stretch is through (`done`), the person
 *  stopped it, the next stretch waits for the stop dialog's answer, or the
 *  page was left. */
export type TrainingEnd = "done" | "stopped" | "waiting" | "left";

const endOf = (s: TrainerPageState): TrainingEnd =>
  s.sharpen.stopped
    ? "stopped"
    : s.phase === "done" || s.phase === "stopped"
      ? s.phase
      : "waiting";

/**
 * Calls `start` each time `store` goes from no training stretch to one,
 * and what it returned, with the reason, when there is none again. One
 * stretch following another ends nothing. Returns the page's goodbye: it
 * ends what runs with `left` and stops following; a second call does
 * nothing.
 */
export function duringTraining(
  store: {
    getState(): TrainerPageState;
    subscribe(listener: () => void): () => void;
  },
  start: () => (why: TrainingEnd) => void,
): () => void {
  let stop: ((why: TrainingEnd) => void) | null = null;
  const finish = (why: TrainingEnd): void => {
    const end = stop;
    stop = null;
    end?.(why);
  };
  const unsubscribe = store.subscribe(() => {
    const s = store.getState();
    if (s.current !== null || s.sharpen.current !== null) stop ??= start();
    else if (stop !== null) finish(endOf(s));
  });
  return () => {
    unsubscribe();
    finish("left");
  };
}
