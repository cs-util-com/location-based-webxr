/**
 * A wait with an end, for a request that may hang: such a request never
 * rejects by itself.
 *
 * @see arrives-within.ts.md
 */

import { within } from "gps-plus-slam-app-framework/utils/within";

/**
 * What `arriving` settles to, or a rejection once `limitMs` have passed. The
 * request itself goes on; its late answer is dropped.
 */
export function arrivesWithin<T>(
  arriving: Promise<T>,
  limitMs: number,
): Promise<T> {
  return within(arriving, limitMs, () => {
    throw new Error(`nothing arrived within ${String(limitMs / 1000)} s`);
  });
}
