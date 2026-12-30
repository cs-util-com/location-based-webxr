/**
 * A time limit for a promise that may never settle.
 *
 * @see within.ts.md
 */

/** The limit is waited for in this many steps. */
const STEPS = 20;

/**
 * Settles as `work` does, or as `late` says once `ms` have passed. The work
 * itself is not stopped; what it does later is ignored here.
 *
 * The wait goes in steps, so a page that blocks its thread while it starts
 * uses up one step and not the limit: an answer that came meanwhile is
 * delivered before the next step ends.
 */
export function within<T>(
  work: Promise<T>,
  ms: number,
  late: () => T
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let stepsLeft = STEPS;
    const step = (): void => {
      stepsLeft -= 1;
      if (stepsLeft > 0) {
        timer = setTimeout(step, ms / STEPS);
        return;
      }
      try {
        resolve(late());
      } catch (error) {
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    };
    let timer = setTimeout(step, ms / STEPS);
    const stop = (): void => {
      clearTimeout(timer);
    };
    work.then(
      (value) => {
        stop();
        resolve(value);
      },
      (error: unknown) => {
        stop();
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    );
  });
}
