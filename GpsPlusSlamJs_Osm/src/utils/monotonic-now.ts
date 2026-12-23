/**
 * The package's one clock for durations and waits.
 *
 * @see monotonic-now.ts.md
 */

/**
 * Milliseconds on a clock that a correction of the device's time does not
 * move. Its zero point is arbitrary, so only differences mean anything.
 *
 * Without the `performance` global (some test environments, older embedded
 * runtimes) it is the wall clock: a missing global must not throw inside a
 * download.
 */
export function monotonicNow(): number {
  return typeof performance === "undefined" ? Date.now() : performance.now();
}
