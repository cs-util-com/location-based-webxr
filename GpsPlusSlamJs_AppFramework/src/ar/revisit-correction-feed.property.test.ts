/**
 * Property test for the revisit correction feed.
 *
 * Why this test matters: corrections and frame moves arrive in any order
 * (a solve can finish after the frame moved). For any interleaving, the
 * store must end up holding exactly the corrections whose first node lies
 * after the last frame move before them, in arrival order, and the worker
 * must receive one reset per frame move at the clock time of that move.
 * The recording must hold one `revisit-reset` note per counted reset, at
 * the same times, as many as the client's `resets`.
 */
import '../test-setup';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { configureStore, type UnknownAction } from '@reduxjs/toolkit';
import {
  gpsDataReducer,
  setZeroPos,
  type RevisitWorkerLike,
} from 'gps-plus-slam-js';
import { createRevisitCorrectionFeed } from './revisit-correction-feed';
import { odometryFrameReducer } from '../state/odometry-frame-slice';
import { originReset } from '../state/tracking-slice';
import { correctionOf } from '../test-utils/revisit-correction-fixtures';
import { selectRevisitCorrection } from './revisit-correction-registry';

type Step =
  | { readonly kind: 'move'; readonly dt: number }
  | { readonly kind: 'correction'; readonly dt: number; readonly back: number };

const stepArb: fc.Arbitrary<Step> = fc.oneof(
  fc.record({
    kind: fc.constant('move' as const),
    dt: fc.integer({ min: 1, max: 5000 }),
  }),
  fc.record({
    kind: fc.constant('correction' as const),
    dt: fc.integer({ min: 1, max: 5000 }),
    // How far before the clock its first node lies.
    back: fc.integer({ min: 0, max: 8000 }),
  })
);

describe('revisit correction feed properties', () => {
  it('dispatches exactly the corrections newer than the last frame move', () => {
    fc.assert(
      fc.property(fc.array(stepArb, { maxLength: 30 }), (steps) => {
        let clock = 100_000;
        const posted: { type: string; t?: number }[] = [];
        const worker: RevisitWorkerLike = {
          onmessage: null,
          onerror: null,
          postMessage: (m) => posted.push(m as { type: string }),
          terminate: () => {},
        };
        const feed = createRevisitCorrectionFeed({
          createWorker: () => worker,
          licenseKey: 'k',
          now: () => clock,
        });
        const store = configureStore({
          reducer: {
            gpsData: gpsDataReducer,
            odometryFrame: odometryFrameReducer,
          },
          middleware: (d) =>
            d({ serializableCheck: false, immutableCheck: false }),
        });
        store.dispatch(setZeroPos({ lat: 47.5, lon: 8.7 }));
        const resetNotes: Record<string, unknown>[] = [];
        const dispatch = store.dispatch;
        store.dispatch = ((a: UnknownAction) => {
          const p = (a as { payload?: { kind?: string; detail?: never } })
            .payload;
          if (a.type === 'diagnostics/note' && p?.kind === 'revisit-reset') {
            resetNotes.push(p.detail!);
          }
          return dispatch(a);
        }) as typeof store.dispatch;
        feed.attach(store);
        const seen: number[] = [];
        store.subscribe(() => {
          const c = selectRevisitCorrection(store.getState());
          if (c !== null && seen[seen.length - 1] !== c.generation)
            seen.push(c.generation);
        });
        let lastMove = -Infinity;
        // The worker's segment: each reset starts a new one, announced by
        // the worker's reset record, and its corrections carry it.
        let segment = 0;
        const moves: number[] = [];
        const want: number[] = [];
        steps.forEach((step, i) => {
          clock += step.dt;
          if (step.kind === 'move') {
            lastMove = clock;
            moves.push(clock);
            store.dispatch(originReset(null));
            segment += 1;
            worker.onmessage?.({
              data: {
                type: 'check',
                record: { kind: 'reset', t: clock, segment },
              },
            } as MessageEvent);
            return;
          }
          const first = clock - step.back;
          if (first > lastMove) want.push(i + 1);
          const { source: _s, ...wire } = correctionOf(
            [
              [first, 0, 0, 0, 0],
              [first + 1000, 0.1, 0, 0, 1],
            ],
            { generation: i + 1, segment }
          );
          worker.onmessage?.({
            data: { type: 'correction', correction: wire },
          } as MessageEvent);
        });
        expect(seen).toEqual(want);
        expect(
          posted.filter((m) => m.type === 'reset').map((m) => m.t)
        ).toEqual(moves);
        expect(resetNotes.map((d) => d.t)).toEqual(moves);
        expect(resetNotes.map((d) => d.resets)).toEqual(
          moves.map((_, i) => i + 1)
        );
        expect(resetNotes).toHaveLength(feed.stats()!.resets);
      }),
      { numRuns: 200 }
    );
  });
});
