/**
 * Why this test matters: for ANY reachable state the two ways on and the two
 * ways out must be on the page, each with words; the main button must be one
 * that can be tapped or says what it waits for; nothing may start from a zip
 * that is not there or is being written; and a zip that is not known to be
 * safe is never pushed aside by another main button, except for a splat.
 */
import { combineReducers } from '@reduxjs/toolkit';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { CAPTURE_ACTION } from 'gps-plus-slam-app-framework/ar/walk-captures';
import { recordDepthSample } from 'gps-plus-slam-app-framework/state/recording-slice';
import {
  endPageReducer,
  replayNotOpened,
  replayOpened,
  replayOpening,
} from '../state/end-page-slice';
import {
  photoPositionsAwaited,
  photoPositionsEnded,
  photoPositionsReducer,
  photoPositionsSaving,
  photoPositionsStarted,
} from '../state/photo-positions-slice';
import {
  handoverBegun,
  handoverEnded,
  handoverOffered,
  handoverRefused,
  scanHandoverReducer,
} from '../state/scan-handover-slice';
import {
  packagingFailed,
  packagingProgressed,
  packagingStarted,
  packagingSucceeded,
  sessionExportReducer,
  zipDelivered,
  zipDoubted,
  zipShared,
} from '../state/session-export-slice';
import { summaryExitDecision } from './session-export-view';
import { describeEndPage } from './end-page-model';

const reduce = combineReducers({
  sessionExport: sessionExportReducer,
  photoPositions: photoPositionsReducer,
  scanHandover: scanHandoverReducer,
  endPage: endPageReducer,
});
const n = fc.integer({ min: 0, max: 50 });
const action = fc.oneof(
  fc.constantFrom(
    packagingStarted({ sessionName: 'r', zipFilename: 'r.zip' }),
    packagingFailed({ error: 'e' }),
    zipDelivered('r'),
    zipShared('r'),
    zipDoubted('r'),
    photoPositionsStarted('r'),
    photoPositionsSaving('r'),
    photoPositionsAwaited(true),
    photoPositionsAwaited(false),
    photoPositionsEnded({ sessionName: 'r', phase: 'done' }),
    photoPositionsEnded({ sessionName: 'r', phase: 'failed' }),
    handoverOffered('a'),
    handoverBegun('a'),
    handoverEnded('a'),
    handoverRefused('a'),
    replayOpening(),
    replayOpened(),
    replayNotOpened(),
    { type: CAPTURE_ACTION },
    recordDepthSample({
      timestamp: 1,
      cameraPos: [0, 0, 0],
      cameraRot: [0, 0, 0, 1],
      points: [],
    })
  ),
  fc.record({ filesDone: n, filesTotal: n }).map((p) => packagingProgressed(p)),
  fc
    .record({ zipSizeBytes: n, zipFileCount: n })
    .map((p) => packagingSucceeded({ ...p, qrAnchors: [] }))
);

describe('describeEndPage (properties)', () => {
  it('always offers every action with words, and starts nothing from a zip that is not ready', () => {
    fc.assert(
      fc.property(
        fc.array(action, { maxLength: 30 }),
        fc.boolean(),
        (actions, forSplat) => {
          const init = { type: '@@init' };
          let state = reduce(undefined, init);
          for (const a of actions) {
            state = reduce(state, a);
            const {
              main,
              hint,
              actions: all,
            } = describeEndPage(state, forSplat);
            const { packaging, delivered, shared, doubted } =
              state.sessionExport;
            const saving = state.photoPositions.phase === 'saving';
            expect(hint).not.toBe('');
            for (const one of Object.values(all)) {
              expect(one.label).not.toBe('');
              expect(one.text).not.toBe('');
              // Each line is an implication "if A then B", written !A || B.
              expect(!one.busy || one.disabled).toBe(true);
            }
            if (packaging !== 'ready' || saving) {
              expect(all.show3d.disabled && all.splat.disabled).toBe(true);
            }
            const mayShare = packaging === 'ready' || packaging === 'failed';
            expect(mayShare || all.share.disabled).toBe(true);
            // Leaving is never offered where it is refused.
            const blocked =
              summaryExitDecision(state.sessionExport, saving) === 'block';
            expect(!blocked || all.again.disabled).toBe(true);
            const safe = shared || (delivered && !doubted);
            expect(safe || forSplat || main === 'share').toBe(true);
            const m = /Packaging (\d+) \/ (\d+)/.exec(all.share.label);
            expect(!m || Number(m[1]) < Number(m[2])).toBe(true);
          }
        }
      ),
      { numRuns: 300 }
    );
  });
});
