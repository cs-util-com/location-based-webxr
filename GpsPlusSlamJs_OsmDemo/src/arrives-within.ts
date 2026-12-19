/**
 * A wait with an end, for a request that may hang: such a request never
 * rejects by itself.
 *
 * @see arrives-within.ts.md
 */

/**
 * What `arriving` settles to, or a rejection once `limitMs` have passed. The
 * request itself goes on; its late answer is dropped.
 */
export async function arrivesWithin<T>(
  arriving: Promise<T>,
  limitMs: number,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`nothing arrived within ${String(limitMs / 1000)} s`));
    }, limitMs);
  });
  try {
    return await Promise.race([arriving, limit]);
  } finally {
    clearTimeout(timer);
  }
}
