/**
 * Why this test matters: the summary's Share button and its label are drawn
 * from this slice while a zip packs in the background. For ANY sequence of
 * actions (out of order, duplicated, malformed), the slice must never show
 * more files done than the total, never count down within one attempt,
 * reach `ready` only through `packaging`, mark a zip delivered only while
 * it is ready and only for a delivery naming its session, and keep the step label moving forward. A slice that broke
 * one of these would show a wrong or stuck state for a recording the user is
 * waiting to share.
 */

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { UnknownAction } from '@reduxjs/toolkit';
import {
  STOP_STEPS,
  packagingFailed,
  packagingProgressed,
  packagingStarted,
  packagingSucceeded,
  sessionExportReducer,
  stopReset,
  stopStepReached,
  zipDelivered,
  zipShared,
  type SessionExportState,
} from './session-export-slice';

const count = fc.oneof(
  fc.integer({ min: -2, max: 40 }),
  fc.constant(Number.NaN),
  fc.double({ min: 0, max: 40, noNaN: true })
);

const action: fc.Arbitrary<UnknownAction> = fc.oneof(
  fc.constantFrom(...STOP_STEPS).map((s) => stopStepReached(s)),
  fc.constant(stopReset()),
  fc
    .record({
      sessionName: fc.constantFrom('', 'rec', 'rec-2'),
      zipFilename: fc.constantFrom('', 'a.zip'),
    })
    .map((p) => packagingStarted(p)),
  fc
    .record({ filesDone: count, filesTotal: count })
    .map((p) => packagingProgressed(p)),
  fc
    .record({ zipSizeBytes: count, zipFileCount: count })
    .map((p) => packagingSucceeded({ ...p, qrAnchors: [] })),
  fc.string({ maxLength: 5 }).map((error) => packagingFailed({ error })),
  fc.constantFrom('', 'rec', 'rec-2').map((s) => zipDelivered(s)),
  fc.constantFrom('', 'rec', 'rec-2').map((s) => zipShared(s))
);

type Act = Parameters<typeof sessionExportReducer>[1];

// Each check is an implication "if A then B", written as !A || B.
function progressMonotonic(prev: SessionExportState, next: SessionExportState) {
  const both = next.packaging === 'packaging' && prev.packaging === 'packaging';
  return !both || next.filesDone >= prev.filesDone;
}
function readyOnlyViaPackaging(
  prev: SessionExportState,
  next: SessionExportState
) {
  const becameReady = next.packaging === 'ready' && prev.packaging !== 'ready';
  return (
    !becameReady ||
    (prev.packaging === 'packaging' && Number.isFinite(next.zipSizeBytes))
  );
}
function deliveredOnlyForItsSession(
  prev: SessionExportState,
  next: SessionExportState,
  a: Act
) {
  const became = next.delivered && !prev.delivered;
  return (
    !became ||
    ((a.type === zipDelivered.type || a.type === zipShared.type) &&
      (a as { payload?: unknown }).payload === next.sessionName)
  );
}
function stepsForward(
  prev: SessionExportState,
  next: SessionExportState,
  a: Act
) {
  if (a.type === stopReset.type) return true;
  if (prev.stopStep === null || next.stopStep === null) return true;
  return STOP_STEPS.indexOf(next.stopStep) >= STOP_STEPS.indexOf(prev.stopStep);
}

describe('sessionExport slice (properties)', () => {
  it('keeps progress in range and monotonic, ready only via packaging, steps forward', () => {
    fc.assert(
      fc.property(fc.array(action, { maxLength: 40 }), (actions) => {
        let state: SessionExportState = sessionExportReducer(undefined, {
          type: '@@init',
        });
        for (const a of actions) {
          const next = sessionExportReducer(state, a);
          expect(next.filesDone).toBeGreaterThanOrEqual(0);
          expect(next.filesDone).toBeLessThanOrEqual(
            Math.max(next.filesTotal, 0)
          );
          expect(Number.isInteger(next.filesDone)).toBe(true);
          expect(progressMonotonic(state, next)).toBe(true);
          expect(readyOnlyViaPackaging(state, next)).toBe(true);
          expect(next.packaging === 'idle' || !!next.sessionName).toBe(true);
          expect(stepsForward(state, next, a)).toBe(true);
          // A delivered zip is always a built one.
          expect(!next.delivered || next.packaging === 'ready').toBe(true);
          expect(!next.shared || next.delivered).toBe(true);
          // ...and only by a delivery naming its own session.
          expect(deliveredOnlyForItsSession(state, next, a)).toBe(true);
          state = next;
        }
      }),
      { numRuns: 300 }
    );
  });
});
