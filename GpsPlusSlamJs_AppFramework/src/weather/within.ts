/**
 * A time limit for a promise that may never settle.
 *
 * @see within.ts.md
 */

/**
 * Settles as `work` does, or as `late` says once `ms` have passed. The work
 * itself is not stopped; what it does later is ignored here.
 */
export function within<T>(
  work: Promise<T>,
  ms: number,
  late: () => T
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      try {
        resolve(late());
      } catch (error) {
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    }, ms);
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
