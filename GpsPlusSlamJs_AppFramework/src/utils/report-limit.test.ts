/**
 * What counts as the same report, and whose place it takes.
 *
 * Why these tests matter: the error service takes 5,000 reports a month from
 * all apps together. A key that is too fine lets one loop use them up, one
 * that is too coarse hides a second fault behind the first.
 */

import type { ErrorEvent } from '@sentry/browser';
import { expect, it } from 'vitest';

import {
  createReportLimit,
  MAX_LOGGED_REPORTS,
  MAX_REPORTS,
} from './report-limit';

function crash(value: string, line = 1, cause?: string): ErrorEvent {
  const error = {
    type: 'Error',
    value,
    mechanism: { type: 'onerror', handled: false },
    stacktrace: { frames: [{ filename: 'a.js', lineno: line, colno: 1 }] },
  };
  return {
    type: undefined,
    exception: {
      values: cause ? [{ type: 'Error', value: cause }, error] : [error],
    },
  };
}

it('tells errors apart by text and by place', () => {
  const mayGo = createReportLimit();
  expect(mayGo(crash('a'))).toBe(true);
  expect(mayGo(crash('a'))).toBe(false);
  expect(mayGo(crash('b'))).toBe(true);
  expect(mayGo(crash('a', 2))).toBe(true);
});

it('looks at the error itself and not at its cause', () => {
  // Why: the SDK puts the causes first; one lost connection causes many
  // different faults.
  const mayGo = createReportLimit();
  expect(mayGo(crash('a', 1, 'offline'))).toBe(true);
  expect(mayGo(crash('b', 1, 'offline'))).toBe(true);
});

it('goes by the group where a report has one', () => {
  // Why: the logger groups "frame 12" and "frame 87"; they are one fault.
  const mayGo = createReportLimit();
  const line = (message: string): ErrorEvent => ({
    type: undefined,
    message,
    fingerprint: ['log', 'warning', 'Tour', 'frame {n}'],
  });
  expect(mayGo(line('frame 12'))).toBe(true);
  expect(mayGo(line('frame 87'))).toBe(false);
});

it('keeps places for crashes, and none for more than its limit', () => {
  const mayGo = createReportLimit();
  const warnings = Array.from({ length: 20 }, (_, i) =>
    mayGo({ type: undefined, message: `w${i}` })
  );
  const crashes = Array.from({ length: 20 }, (_, i) => mayGo(crash(`c${i}`)));
  expect(warnings.filter(Boolean)).toHaveLength(MAX_LOGGED_REPORTS);
  expect(crashes.filter(Boolean)).toHaveLength(
    MAX_REPORTS - MAX_LOGGED_REPORTS
  );
});
