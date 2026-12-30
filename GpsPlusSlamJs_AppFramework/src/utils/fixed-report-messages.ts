/**
 * An error report without a word the app wrote: for an app whose messages
 * name what its users made, in text no scrubber rule can tell from any other.
 *
 * Pure; `app-monitor.ts` runs it before the scrubber.
 *
 * @see fixed-report-messages.ts.md
 */

import type { ErrorEvent } from '@sentry/browser';

/** What stands in place of an error's own text. */
export const FIXED_ERROR_TEXT = 'message withheld';

/**
 * The event with every message replaced: a line of the framework's logger
 * becomes its tag and level, an error (its causes too) keeps its type and
 * stack. The group loses its text likewise, and a group the logger did not
 * make is dropped.
 */
export function withFixedMessages(event: ErrorEvent): ErrorEvent {
  const { fingerprint, logentry: _dropped, ...rest } = event;
  // The logger's group: ['log', level, tag, <text>].
  const isLogged = fingerprint?.[0] === 'log' && fingerprint.length === 4;
  const fixed: ErrorEvent = { ...rest };
  if (event.message !== undefined) {
    fixed.message = isLogged
      ? `[${fingerprint[2]}] ${fingerprint[1]}`
      : FIXED_ERROR_TEXT;
  }
  if (isLogged) fixed.fingerprint = fingerprint.slice(0, 3);
  if (event.exception?.values !== undefined) {
    fixed.exception = {
      ...event.exception,
      values: event.exception.values.map((value) => ({
        ...value,
        value: FIXED_ERROR_TEXT,
      })),
    };
  }
  return fixed;
}
