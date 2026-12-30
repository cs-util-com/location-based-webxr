/**
 * The limit over any order of reports.
 *
 * Why: errors and warnings come interleaved in ways no example lists; the
 * promise to the monthly quota and to the crashes must hold for all of them.
 */

import type { ErrorEvent } from '@sentry/browser';
import fc from 'fast-check';
import { expect, it } from 'vitest';

import {
  createReportLimit,
  MAX_LOGGED_REPORTS,
  MAX_REPORTS,
} from './report-limit';

const report = fc.record({
  isCrash: fc.boolean(),
  // Letters: numbers in a text do not tell reports apart.
  text: fc.constantFrom(...'abcdefghijklmnop'),
});

const eventOf = (r: { isCrash: boolean; text: string }): ErrorEvent => ({
  type: undefined,
  exception: {
    values: [
      {
        type: r.isCrash ? 'Crash' : 'Logged',
        value: r.text,
        mechanism: { type: 'x', handled: !r.isCrash },
      },
    ],
  },
});

it('sends each once, at most ten, and leaves five places to crashes', () => {
  fc.assert(
    fc.property(fc.array(report, { maxLength: 60 }), (reports) => {
      const mayGo = createReportLimit();
      const sent = reports.filter((r) => mayGo(eventOf(r)));
      const keys = sent.map((r) => `${r.isCrash} ${r.text}`);
      expect(new Set(keys).size).toBe(keys.length);
      expect(sent.length).toBeLessThanOrEqual(MAX_REPORTS);
      const logged = sent.filter((r) => !r.isCrash).length;
      expect(logged).toBeLessThanOrEqual(MAX_LOGGED_REPORTS);
      const crashes = new Set(
        reports.filter((r) => r.isCrash).map((r) => r.text)
      ).size;
      expect(sent.length - logged).toBeGreaterThanOrEqual(
        Math.min(crashes, MAX_REPORTS - MAX_LOGGED_REPORTS)
      );
    })
  );
});
