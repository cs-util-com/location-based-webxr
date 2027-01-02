/**
 * How long the AR page waits for code that it loads late. A request on a
 * weak signal can hang without an error, so every such wait ends by itself.
 *
 * @see code-in-time.ts.md
 */

/** The page's host did not answer, or the code did not come in time. */
export class HostOutOfReach extends Error {}

/** Longest wait of one call for the code (ms), so a request that hangs on a
 *  weak signal is said. */
export const LOADED_WITHIN_MS = 20_000;

/** `work`, or a {@link HostOutOfReach} once {@link LOADED_WITHIN_MS} have
 *  passed, after `late`. */
export async function inTime<T>(
  work: Promise<T>,
  late?: () => void,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      late?.();
      reject(new HostOutOfReach("the code did not come in time"));
    }, LOADED_WITHIN_MS);
  });
  try {
    return await Promise.race([work, limit]);
  } finally {
    clearTimeout(timer);
  }
}
