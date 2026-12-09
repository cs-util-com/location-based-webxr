import '../test-setup';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type * as Lib from 'gps-plus-slam-js';
import { gpsDataReducer, type RevisitWorkerLike } from 'gps-plus-slam-js';
import { configureStore, type UnknownAction } from '@reduxjs/toolkit';
import { startRevisitCorrectionFeed } from './revisit-correction-feed';
import { odometryFrameReducer } from '../state/odometry-frame-slice';
import { clearXrFrameUpdates, runXrFrameUpdates } from './xr-frame-loop';

/** The client's `getStats` calls, counted through a wrapped client. */
const statsCalls = vi.hoisted(() => ({ n: 0 }));

/** A reset message the wrapped client posts while it is constructed. */
const resetOnCreate = vi.hoisted(() => ({
  message: null as null | Record<string, unknown>,
}));

/** The worker as the feed hands it to the client (its reset wrapper). */
const handed = vi.hoisted(() => ({
  worker: null as null | { postMessage(message: unknown): void },
}));

vi.mock('gps-plus-slam-js', async (importOriginal) => {
  const lib = await importOriginal<typeof Lib>();
  return {
    ...lib,
    createRevisitCorrectionClient: (
      ...args: Parameters<typeof lib.createRevisitCorrectionClient>
    ) => {
      handed.worker = args[0];
      if (resetOnCreate.message !== null) {
        args[0].postMessage(resetOnCreate.message);
      }
      const client = lib.createRevisitCorrectionClient(...args);
      const getStats = client.getStats.bind(client);
      client.getStats = () => {
        statsCalls.n++;
        return getStats();
      };
      return client;
    },
  };
});

const worker = (): RevisitWorkerLike => ({
  onmessage: null,
  onerror: null,
  postMessage: () => {},
  terminate: () => {},
});

const POSE = {
  views: [
    {
      transform: {
        position: { x: 0, y: 1.5, z: 0 },
        orientation: { x: 0, y: 0, z: 0, w: 1 },
      },
      projectionMatrix: new Float32Array(16),
    },
  ],
};

afterEach(() => {
  clearXrFrameUpdates();
  resetOnCreate.message = null;
});

describe('startRevisitCorrectionFeed frame cost', () => {
  // Why: the stop check builds the client's stats object; on every render
  // frame that is 60 objects a second for a stop the client also reports
  // as a check record. A frame asks at most once a second.
  it('asks the client whether it stopped at most once a second', () => {
    let clock = 0;
    const feed = startRevisitCorrectionFeed({
      createWorker: worker,
      licenseKey: 'k',
      now: () => clock,
    });
    statsCalls.n = 0;
    for (let i = 0; i < 60; i++) {
      clock = i * 16;
      runXrFrameUpdates({
        frame: {} as XRFrame,
        referenceSpace: {} as XRReferenceSpace,
        session: {} as XRSession,
        pose: POSE as unknown as XRViewerPose,
        dt: 0.016,
        elapsed: i * 0.016,
      });
    }
    expect(statsCalls.n).toBeLessThanOrEqual(1);
    feed.dispose();
  });

  // Why: the feed sees each reset the client posts through a wrapper around
  // the worker. A client that posts a reset while it is constructed must
  // not reach the feed's state before it exists: that would throw inside
  // the start and turn the whole feature off for the session, blamed on
  // the worker, instead of leaving one reset without a note.
  it('stays on when the client posts a reset while it is constructed', () => {
    resetOnCreate.message = { type: 'reset', reason: 'early', t: 5 };
    const feed = startRevisitCorrectionFeed({
      createWorker: worker,
      licenseKey: 'k',
      now: () => 0,
    });
    expect(feed.isEnabled()).toBe(true);
    expect(feed.configDetail().reason).toBeNull();
    // The reset is counted even with no store to note it into: the next
    // note's `resets` is what shows it.
    const store = configureStore({
      reducer: { gpsData: gpsDataReducer, odometryFrame: odometryFrameReducer },
    });
    const seen: UnknownAction[] = [];
    const dispatch = store.dispatch;
    store.dispatch = ((a: UnknownAction) => {
      seen.push(a);
      return dispatch(a);
    }) as typeof store.dispatch;
    feed.attach(store);
    handed.worker!.postMessage({ type: 'reset', reason: 'pose jump', t: 9 });
    const notes = seen.filter((a) => a.type === 'diagnostics/note');
    expect(notes).toHaveLength(1);
    expect(
      (notes[0] as unknown as { payload: { detail: unknown } }).payload.detail
    ).toEqual({ t: 9, reason: 'pose jump', resets: 2 });
    feed.dispose();
  });

  // Why: the reset message is the library's; a reason that is not a string
  // must not reach the recording as the text "undefined".
  it('records a reset message without a reason as "no reason"', () => {
    const feed = startRevisitCorrectionFeed({
      createWorker: worker,
      licenseKey: 'k',
      now: () => 7,
    });
    const store = configureStore({
      reducer: { gpsData: gpsDataReducer, odometryFrame: odometryFrameReducer },
    });
    const seen: UnknownAction[] = [];
    const dispatch = store.dispatch;
    store.dispatch = ((a: UnknownAction) => {
      seen.push(a);
      return dispatch(a);
    }) as typeof store.dispatch;
    feed.attach(store);
    handed.worker!.postMessage({ type: 'reset', t: 5 });
    const notes = seen.filter((a) => a.type === 'diagnostics/note');
    expect(notes).toHaveLength(1);
    expect(
      (notes[0] as unknown as { payload: { detail: unknown } }).payload.detail
    ).toEqual({ t: 5, reason: 'no reason', resets: 1 });
    feed.dispose();
  });

  // Why: the reset message is the library's, and a note detail is flat and
  // JSON-safe, as every check record's: a time that is not a finite number
  // must reach the recording as null, not as NaN.
  it('records a reset message without a finite time with t null', () => {
    const feed = startRevisitCorrectionFeed({
      createWorker: worker,
      licenseKey: 'k',
      now: () => 7,
    });
    const store = configureStore({
      reducer: { gpsData: gpsDataReducer, odometryFrame: odometryFrameReducer },
    });
    const seen: UnknownAction[] = [];
    const dispatch = store.dispatch;
    store.dispatch = ((a: UnknownAction) => {
      seen.push(a);
      return dispatch(a);
    }) as typeof store.dispatch;
    feed.attach(store);
    handed.worker!.postMessage({ type: 'reset', reason: 'pose gap' });
    // Number(null) is 0, a real-looking capture time: only a number counts.
    handed.worker!.postMessage({ type: 'reset', reason: 'pose gap', t: null });
    const notes = seen.filter((a) => a.type === 'diagnostics/note');
    expect(notes).toHaveLength(2);
    const details = notes.map(
      (n) => (n as unknown as { payload: { detail: unknown } }).payload.detail
    );
    expect(details).toEqual([
      { t: null, reason: 'pose gap', resets: 1 },
      { t: null, reason: 'pose gap', resets: 2 },
    ]);
    feed.dispose();
  });
});
