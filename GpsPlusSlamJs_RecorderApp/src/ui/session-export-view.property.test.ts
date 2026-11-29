/**
 * Why this test matters: for ANY reachable slice state, the Share button
 * must be tappable exactly when there is something to do (share a ready zip,
 * or retry a failed one), never while a zip is being built; a busy button is
 * always disabled; leaving the summary is never allowed mid-packaging, nor
 * without a question while a built zip has not left the device; and a
 * shown count never reads more files done than the total.
 */

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  packagingFailed,
  packagingProgressed,
  packagingStarted,
  packagingSucceeded,
  sessionExportReducer,
  zipDelivered,
  type SessionExportState,
} from '../state/session-export-slice';
import {
  describeSessionExport,
  summaryExitDecision,
} from './session-export-view';

const n = fc.integer({ min: 0, max: 50 });
const action = fc.oneof(
  fc.constant(packagingStarted({ sessionName: 'r', zipFilename: 'r.zip' })),
  fc.record({ filesDone: n, filesTotal: n }).map((p) => packagingProgressed(p)),
  fc
    .record({ zipSizeBytes: n, zipFileCount: n })
    .map((p) => packagingSucceeded({ ...p, qrAnchors: [] })),
  fc.constant(packagingFailed({ error: 'e' })),
  fc.constant(zipDelivered('r'))
);

describe('describeSessionExport (properties)', () => {
  it('enables Share only for ready or failed, and never lets the user leave mid-packaging', () => {
    fc.assert(
      fc.property(fc.array(action, { maxLength: 25 }), (actions) => {
        let s: SessionExportState = sessionExportReducer(undefined, {
          type: '@@init',
        });
        for (const a of actions) {
          s = sessionExportReducer(s, a);
          const v = describeSessionExport(s);
          const actionable =
            s.packaging === 'ready' || s.packaging === 'failed';
          expect(!v.share.disabled && !v.share.hidden).toBe(actionable);
          // Each line is an implication "if A then B", written as !A || B.
          expect(!v.share.busy || v.share.disabled).toBe(true);
          const packaging = s.packaging === 'packaging';
          expect(
            !packaging ||
              (summaryExitDecision(s) === 'block' && v.newRecordingDisabled)
          ).toBe(true);
          // A built zip that never left the page is never left silently.
          expect(
            s.packaging !== 'ready' ||
              s.delivered ||
              summaryExitDecision(s) === 'confirm'
          ).toBe(true);
          const m = /Packaging (\d+) \/ (\d+)/.exec(v.share.label);
          expect(!m || Number(m[1]) < Number(m[2])).toBe(true);
        }
      }),
      { numRuns: 300 }
    );
  });
});
