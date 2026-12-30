/**
 * No word of the app survives, whatever the shape of the report.
 *
 * Why this matters: an app that withholds its messages promises its users
 * that what they named never leaves the device.
 */

import type { ErrorEvent } from '@sentry/browser';
import fc from 'fast-check';
import { expect, it } from 'vitest';

import { withFixedMessages } from './fixed-report-messages';

const SECRET = 'Rosalind';
const words = fc
  .tuple(fc.string(), fc.string())
  .map(([before, after]) => `${before}${SECRET}${after}`);

const event: fc.Arbitrary<ErrorEvent> = fc.record(
  {
    type: fc.constant(undefined),
    message: words,
    logentry: fc.record({ message: words }),
    fingerprint: fc.oneof(
      fc.array(words, { maxLength: 5 }),
      words.map((text) => ['log', 'warning', 'Tour', text])
    ),
    exception: fc.record({
      values: fc.array(
        fc.record({
          type: fc.constantFrom('Error', 'TypeError'),
          value: words,
          stacktrace: fc.constant({ frames: [{ filename: 'a.js' }] }),
        }),
        { maxLength: 3 }
      ),
    }),
  },
  { requiredKeys: ['type'] }
);

it('withholds every text, and keeps the type and stack of every error', () => {
  fc.assert(
    fc.property(event, (given) => {
      const out = withFixedMessages(given);
      expect(JSON.stringify(out)).not.toContain(SECRET);
      const traces = (e: ErrorEvent) =>
        e.exception?.values?.map((v) => [v.type, v.stacktrace]);
      expect(traces(out)).toEqual(traces(given));
    })
  );
});
