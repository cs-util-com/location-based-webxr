/**
 * Words for a start that takes long.
 *
 * Until the worker has answered its first call the page has no map, no rules
 * and no place to report from, so nothing else can say that it still waits.
 *
 * @see slow-start.ts.md
 */

/** How long the start may take before the page says so, ms. */
export const SLOW_START_MS = 10_000;

export const SLOW_START_MESSAGE =
  "The start is taking longer than usual. The connection may be weak; still trying…";

/** Where the start's words go. */
export interface StartWords {
  /** The start takes long. */
  readonly say: (message: string) => void;
  /** It is done after all: the words can go. */
  readonly unsay: () => void;
  /** It failed, and nothing else will fill the page. */
  readonly fail: (message: string) => void;
}

/**
 * What `start` settles to. `say` runs once if that takes longer than
 * {@link SLOW_START_MS}, and then `unsay` when it is done. A start that fails,
 * slowly or at once, says why through `fail` and rejects.
 */
export async function sayWhenSlow<T>(
  start: Promise<T>,
  { say, unsay, fail }: StartWords,
): Promise<T> {
  let hasSaid = false;
  const timer = setTimeout(() => {
    hasSaid = true;
    say(SLOW_START_MESSAGE);
  }, SLOW_START_MS);
  try {
    const answer = await start;
    if (hasSaid) unsay();
    return answer;
  } catch (error) {
    fail(`Failed: ${error instanceof Error ? error.message : String(error)}`);
    throw error;
  } finally {
    clearTimeout(timer);
  }
}
