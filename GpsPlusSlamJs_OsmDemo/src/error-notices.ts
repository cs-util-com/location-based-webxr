/**
 * Which error notices the page still shows: a failure that repeats at every
 * pass of one run is told once, and a dead worker's message is the last one.
 *
 * The page shows one notice at a time, so each new one hides the one before.
 *
 * @see error-notices.ts.md
 */

export interface ErrorNotices {
  /** A run began or the user asked for a new drawing: all is news again. */
  readonly startOver: () => void;
  /** Whether `message` is new since the last start; notes that it was told. */
  readonly isNew: (message: string) => boolean;
  /**
   * The worker died. From here on `message` is the only one to show, also in
   * place of a failure with another cause (a refused location): no map can be
   * drawn until the page is loaded again.
   */
  readonly workerDied: (message: string) => void;
  /** What to show for `message`: itself, or why the worker died. */
  readonly toShow: (message: string) => string;
}

export function createErrorNotices(): ErrorNotices {
  const told = new Set<string>();
  let death: string | undefined;
  return {
    startOver: () => told.clear(),
    isNew(message) {
      if (told.has(message)) return false;
      told.add(message);
      return true;
    },
    workerDied(message) {
      death ??= message;
    },
    toShow: (message) => death ?? message,
  };
}
