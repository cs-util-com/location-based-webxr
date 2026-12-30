/**
 * How many error reports one page load may send, and none of them twice.
 *
 * Pure; `app-monitor.ts` asks it for every report.
 *
 * @see report-limit.ts.md
 */

import type { ErrorEvent } from '@sentry/browser';

/** The most reports of one page load. */
export const MAX_REPORTS = 10;

/** How many of them may be anything but an uncaught error. */
export const MAX_LOGGED_REPORTS = 5;

/** Whether nobody caught it: the SDK marks those it caught itself. */
function isUncaught(event: ErrorEvent): boolean {
  return (event.exception?.values ?? []).some(
    (value) => value.mechanism?.handled === false
  );
}

/** What makes two reports the same: the group if one is given, else the
 *  error's type, text and place. */
function keyOf(event: ErrorEvent): string {
  if (event.fingerprint !== undefined) return JSON.stringify(event.fingerprint);
  // The last one is the error itself; its causes come before it.
  const error = event.exception?.values?.at(-1);
  if (error === undefined) return JSON.stringify([event.message]);
  const { filename, lineno, colno } = error.stacktrace?.frames?.at(-1) ?? {};
  return JSON.stringify([error.type, error.value, filename, lineno, colno]);
}

/**
 * The limit of one page load (or of one worker).
 *
 * @returns whether this report may go; asking uses up its place
 */
export function createReportLimit(): (event: ErrorEvent) => boolean {
  const seen = new Set<string>();
  let logged = 0;
  return (event) => {
    const key = keyOf(event);
    if (seen.has(key) || seen.size >= MAX_REPORTS) return false;
    if (!isUncaught(event)) {
      if (logged >= MAX_LOGGED_REPORTS) return false;
      logged += 1;
    }
    seen.add(key);
    return true;
  };
}
