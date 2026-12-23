/**
 * Undo everything a view or a session made, last first: a step that throws
 * is warned about and the steps after it still run. For a clean-up whose
 * caller goes on whatever happens; `runAllThenThrow` is for one whose caller
 * must learn of the failure.
 *
 * @see undo-all.ts.md
 */
import { createLogger } from './logger.js';

const log = createLogger('Cleanup');

/** Empties `undo` and runs its steps; `what` names their owner in a warning. */
export function undoAll(undo: (() => void)[], what: string): void {
  for (const step of undo.splice(0).reverse()) {
    try {
      step();
    } catch (error) {
      log.warn(`A clean-up step of ${what} failed:`, error);
    }
  }
}
