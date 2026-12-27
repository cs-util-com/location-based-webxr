/**
 * A limit for work that may never end and says nothing then, as a load of
 * the splat renderer whose worker the browser refused. Only time in which
 * the page is seen counts: a hidden page draws nothing and is slowed down.
 *
 * @see time-limit.ts.md
 */

/** How often the time is counted, ms. */
const TICK_MS = 500;

/** What `work` gives, or "late" after `limitMs` of seen time. Rejects as
 *  `work` does; what it does after the limit is ignored. `signal` ends the
 *  waiting at once, as if it were late. */
export function within<T>(
  work: Promise<T>,
  limitMs: number,
  isHidden: () => boolean = () => document.visibilityState === "hidden",
  signal?: AbortSignal,
): Promise<T | "late"> {
  return new Promise((resolve, reject) => {
    let seen = 0;
    const giveUp = (): void => {
      clearInterval(timer);
      resolve("late");
    };
    const timer = setInterval(() => {
      // Counted in ticks, not by the clock: a computer that slept through
      // the night has not waited.
      if (!isHidden()) seen += TICK_MS;
      if (seen >= limitMs) giveUp();
    }, TICK_MS);
    signal?.addEventListener("abort", giveUp, { once: true });
    work.then(resolve, reject).finally(() => {
      clearInterval(timer);
      signal?.removeEventListener("abort", giveUp);
    });
  });
}
