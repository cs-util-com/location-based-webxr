/**
 * Messages an app withholds. That none of its words leaves through the real
 * SDK is tested in `app-monitor.test.ts`.
 *
 * Why these tests matter: such an app's messages name what its users made.
 */

import type { ErrorEvent } from '@sentry/browser';
import { expect, it } from 'vitest';

import { FIXED_ERROR_TEXT, withFixedMessages } from './fixed-report-messages';

it('keeps type, stack and way of capture of an error', () => {
  // Why: without them a report could not be traced to its place.
  const value = {
    type: 'TypeError',
    value: 'Rosalind has no target',
    mechanism: { type: 'onerror', handled: false },
    stacktrace: { frames: [{ filename: 'a.js', lineno: 1 }] },
  };
  const event: ErrorEvent = { type: undefined, exception: { values: [value] } };
  expect(withFixedMessages(event).exception?.values).toEqual([
    { ...value, value: FIXED_ERROR_TEXT },
  ]);
  expect(event.exception?.values?.[0]?.value).toBe('Rosalind has no target');
});

it('drops a group and a message it does not know the parts of', () => {
  const out = withFixedMessages({
    type: undefined,
    message: 'Rosalind',
    logentry: { message: 'Rosalind' },
    fingerprint: ['Rosalind'],
  });
  expect(out.message).toBe(FIXED_ERROR_TEXT);
  expect(JSON.stringify(out)).not.toContain('Rosalind');
});
