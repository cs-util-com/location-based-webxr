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

/**
 * What `start` settles to. `say` runs once if that takes longer than
 * {@link SLOW_START_MS}, and then `unsay` when it has settled, well or not.
 */
export async function sayWhenSlow<T>(
  start: Promise<T>,
  say: (message: string) => void,
  unsay: () => void,
): Promise<T> {
  let hasSaid = false;
  const timer = setTimeout(() => {
    hasSaid = true;
    say(SLOW_START_MESSAGE);
  }, SLOW_START_MS);
  try {
    return await start;
  } finally {
    clearTimeout(timer);
    if (hasSaid) unsay();
  }
}
