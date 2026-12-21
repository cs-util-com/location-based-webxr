import '../test-setup';
import { afterEach, describe, expect, it } from 'vitest';
import { configureStore, type UnknownAction } from '@reduxjs/toolkit';
import {
  arLoopClosureDetected,
  gpsDataReducer,
  odometryTrackingRestarted,
  REVISIT_TUNING_DEFAULTS,
  setZeroPos,
  type RevisitWorkerLike,
} from 'gps-plus-slam-js';
import { subscribeToLogs } from '../utils/logger';
import { SEGMENTING_ACTION_TYPES } from '../state/segmenting-actions';
import {
  createRevisitCorrectionFeed,
  startRevisitCorrectionFeed,
  type RevisitCaptureLike,
  type RevisitSwitchEvent,
} from './revisit-correction-feed';
import { odometryFrameReducer } from '../state/odometry-frame-slice';
import { originReset } from '../state/tracking-slice';
import { clearXrFrameUpdates, runXrFrameUpdates } from './xr-frame-loop';
import { correctionOf } from '../test-utils/revisit-correction-fixtures';
import { selectRevisitCorrection } from './revisit-correction-registry';

/** A worker stand-in: keeps what is posted, plays back what the worker would send. */
function fakeWorker() {
  const posted: { type: string; [k: string]: unknown }[] = [];
  // The transfer list of each post, by the same index as `posted`.
  const transfers: (Transferable[] | undefined)[] = [];
  const worker: RevisitWorkerLike & {
    posted: typeof posted;
    transfers: typeof transfers;
    throwOnReset: boolean;
    terminated: boolean;
    emit(data: unknown): void;
  } = {
    posted,
    transfers,
    throwOnReset: false,
    terminated: false,
    onmessage: null,
    onerror: null,
    postMessage(message, transfer?: Transferable[]) {
      posted.push(message as (typeof posted)[number]);
      transfers.push(transfer);
      const type = (message as { type?: unknown }).type;
      if (worker.throwOnReset && type === 'reset') {
        throw new Error('worker gone');
      }
    },
    terminate() {
      worker.terminated = true;
    },
    emit(data) {
      worker.onmessage?.({ data } as MessageEvent);
    },
  };
  return worker;
}

/** The `revisit-reset` notes dispatched into `store` from now on. */
function resetNotesOf(store: ReturnType<typeof newStore>) {
  const notes: { atMs: number; detail: Record<string, unknown> }[] = [];
  const dispatch = store.dispatch;
  store.dispatch = ((a: UnknownAction) => {
    const p = (a as { payload?: { kind?: string } }).payload;
    if (a.type === 'diagnostics/note' && p?.kind === 'revisit-reset') {
      notes.push(p as (typeof notes)[number]);
    }
    return dispatch(a);
  }) as typeof store.dispatch;
  return notes;
}

/** The `revisit-check` notes dispatched into `store` from now on. */
function checkNotesOf(store: ReturnType<typeof newStore>) {
  const notes: { atMs: number; detail: Record<string, unknown> }[] = [];
  const dispatch = store.dispatch;
  store.dispatch = ((a: UnknownAction) => {
    const p = (a as { payload?: { kind?: string } }).payload;
    if (a.type === 'diagnostics/note' && p?.kind === 'revisit-check') {
      notes.push(p as (typeof notes)[number]);
    }
    return dispatch(a);
  }) as typeof store.dispatch;
  return notes;
}

const logUnsubscribes: Array<() => void> = [];

/** Captures `RevisitCorrection` logger messages until `afterEach` cleans up. */
function captureLogs(): string[] {
  const messages: string[] = [];
  logUnsubscribes.push(
    subscribeToLogs((e) => {
      if (e.tag === 'RevisitCorrection') messages.push(e.message);
    })
  );
  return messages;
}

function newStore() {
  const store = configureStore({
    reducer: { gpsData: gpsDataReducer, odometryFrame: odometryFrameReducer },
    middleware: (d) => d({ serializableCheck: false, immutableCheck: false }),
  });
  store.dispatch(setZeroPos({ lat: 47.5, lon: 8.7 }));
  return store;
}

function setup(nowMs = 50_000) {
  const worker = fakeWorker();
  let clock = nowMs;
  const feed = createRevisitCorrectionFeed({
    createWorker: () => worker,
    licenseKey: 'test-key',
    now: () => clock,
  });
  worker.emit({ type: 'ready' });
  const store = newStore();
  feed.attach(store);
  return {
    worker,
    feed,
    store,
    setClock: (t: number) => {
      clock = t;
    },
  };
}

const resets = (w: ReturnType<typeof fakeWorker>) =>
  w.posted.filter((m) => m.type === 'reset');

const capture = (t: number): RevisitCaptureLike => ({
  timestamp: t,
  blob: new Blob([new Uint8Array([1, 2, 3])]),
  position: { x: 1, y: 1.5, z: -2 },
  rotation: { x: 0, y: 0, z: 0, w: 1 },
});

const PROJECTION = Array.from({ length: 16 }, (_, i) => (i % 5 === 0 ? 1 : 0));

const CORRECTION = correctionOf([
  [10_000, 0, 0, 0, 0],
  [20_000, 0.5, 0, 0.2, 3],
]);

afterEach(() => {
  clearXrFrameUpdates();
  for (const off of logUnsubscribes.splice(0)) off();
});

describe('createRevisitCorrectionFeed', () => {
  // Why: the correction must reach the store, which is what records it and
  // what the registry re-places from.
  it('dispatches a posted correction into the store', () => {
    const logs = captureLogs();
    const { worker, store } = setup();
    const { source: _s, ...wire } = CORRECTION;
    worker.emit({ type: 'correction', correction: wire });
    expect(selectRevisitCorrection(store.getState())?.generation).toBe(1);
    expect(logs.join('\n')).toMatch(
      /switch 1 \(segment 0\): jump 1\.00 m, 2 of 3 edges/
    );
  });

  // Why: the raw frame moves on a tracking restart, a relocalization or a
  // reference-space reset; the worker must start a new segment at that time.
  it('resets the segment on a frame move, at the capture clock', () => {
    const logs = captureLogs();
    const { worker, store, setClock } = setup();
    setClock(61_000);
    store.dispatch(originReset(null));
    expect(resets(worker)).toEqual([
      { type: 'reset', reason: 'odometry frame moved', t: 61_000 },
    ]);
    store.dispatch(setZeroPos({ lat: 47.5, lon: 8.7 })); // no move
    expect(resets(worker)).toHaveLength(1);
    expect(logs.join('\n')).toMatch(/reset: odometry frame moved/);
  });

  // Why: the library's client starts a segment by itself only on a raw pose
  // jump of 1 m or more; an AR loop closure, a tracking restart or a
  // relocalization that moves the frame less is seen only by the app. The
  // library requires the app to reset on every one of them, whatever its
  // size, or the next solve straddles two frames.
  it('resets on every segmenting action, even with no pose jump', () => {
    const { worker, store, setClock, feed } = setup();
    const q = [0, 0, 0, 1] as const;
    const p = [0, 0, 0] as const;
    // Small render poses only: the client's jump rule never fires.
    feed.renderPose(60_900, [0, 1.5, 0], PROJECTION);
    feed.renderPose(60_950, [0.01, 1.5, 0]);
    setClock(61_000);
    store.dispatch(
      odometryTrackingRestarted({
        lastValidOdomPos: p,
        lastValidOdomRot: q,
        newOdomRot: q,
      })
    );
    setClock(62_000);
    store.dispatch(
      arLoopClosureDetected({
        lastPos: p,
        newPos: [0.2, 0, 0],
        lastRot: q,
        newRot: q,
      })
    );
    setClock(63_000);
    store.dispatch({
      type: 'arSpaceCorrection/relocalizationObserved',
      payload: {},
    });
    expect(resets(worker)).toEqual([
      { type: 'reset', reason: 'odometry frame moved', t: 61_000 },
      { type: 'reset', reason: 'odometry frame moved', t: 62_000 },
      { type: 'reset', reason: 'odometry frame moved', t: 63_000 },
    ]);
    // One reset per segmenting action type, none missed.
    expect(resets(worker)).toHaveLength(SEGMENTING_ACTION_TYPES.length);
  });

  // Why: a correction solved before the reset arrives after it; dispatched,
  // it would carry maps of the old frame into the new one. The client
  // refuses one of the old segment; the feed's own guard catches one of a
  // segment the worker started on its own before the reset reached it.
  it('drops a correction that was solved before the last reset', () => {
    const logs = captureLogs();
    const { worker, store, setClock, feed } = setup();
    setClock(25_000);
    store.dispatch(originReset(null));
    // Old segment: the client refuses it before the feed sees it, so its
    // counter of delivered corrections stays at 0.
    const { source: _s, ...wire } = CORRECTION;
    worker.emit({ type: 'correction', correction: wire });
    expect(feed.stats()?.corrections).toBe(0);
    expect(selectRevisitCorrection(store.getState())).toBeNull();
    expect(logs.join('\n')).not.toMatch(/switch 1 /);
    // A segment the worker started at 15 s, before the reset reached it:
    // the client lets it through, the feed drops it by its node times.
    const inFlight = correctionOf(
      [
        [15_000, 0, 0, 0, 0],
        [20_000, 0.4, 0, 0.1, 2],
      ],
      { segment: 1, generation: 2 }
    );
    const { source: _u, ...inFlightWire } = inFlight;
    worker.emit({ type: 'correction', correction: inFlightWire });
    expect(feed.stats()?.corrections).toBe(1);
    expect(selectRevisitCorrection(store.getState())).toBeNull();
    expect(logs.join('\n')).toMatch(/dropped correction 2/);
    // One of the segment the reset started goes through.
    const next = correctionOf(
      [
        [26_000, 0, 0, 0, 0],
        [36_000, 0.3, 0, 0, 1],
      ],
      { segment: 2, generation: 3 }
    );
    const { source: _t, ...nextWire } = next;
    worker.emit({ type: 'correction', correction: nextWire });
    expect(selectRevisitCorrection(store.getState())?.generation).toBe(3);
  });

  // Why: a new recording swaps the store; its corrections must not join
  // the previous recording's segment.
  it('resets on a store swap and dispatches into the new store only', () => {
    const { worker, store, feed } = setup();
    const next = newStore();
    const oldNotes = resetNotesOf(store);
    const newNotes = resetNotesOf(next);
    feed.attach(next);
    expect(resets(worker).map((m) => m.reason)).toEqual(['new recording']);
    // The reset note belongs to the recording the reset starts.
    expect(newNotes.map((n) => n.detail.reason)).toEqual(['new recording']);
    expect(oldNotes).toEqual([]);
    const fresh = correctionOf(
      [
        [60_000, 0, 0, 0, 0],
        [70_000, 0.3, 0, 0, 1],
      ],
      { segment: 1 }
    );
    const { source: _s, ...wire } = fresh;
    worker.emit({ type: 'correction', correction: wire });
    expect(selectRevisitCorrection(next.getState())).not.toBeNull();
    expect(selectRevisitCorrection(store.getState())).toBeNull();
  });

  // Why: the session end terminates the worker and leaves a line in the log.
  it('terminates the worker on dispose', () => {
    const logs = captureLogs();
    const { worker, feed } = setup();
    feed.dispose();
    feed.dispose();
    expect(worker.terminated).toBe(true);
    expect(feed.isEnabled()).toBe(false);
    expect(logs.filter((m) => /session end/.test(m))).toHaveLength(1);
    expect(feed.offerCapture(capture(1), { projection: PROJECTION })).toBe(
      false
    );
  });

  // Why: no worker means the feature is off, never run on the main thread.
  it.each([
    [
      'throws',
      () => {
        throw new Error('workers unsupported');
      },
    ],
    ['returns null', () => null],
  ])('is off when worker creation %s', (_name, createWorker) => {
    const logs = captureLogs();
    const feed = createRevisitCorrectionFeed({ createWorker, licenseKey: 'k' });
    expect(feed.isEnabled()).toBe(false);
    expect(feed.offerCapture(capture(1), { projection: PROJECTION })).toBe(
      false
    );
    expect(feed.stats()).toBeNull();
    expect(logs.join('\n')).toMatch(/off: the correction worker did not start/);
    const store = newStore();
    feed.attach(store);
    store.dispatch(originReset(null));
    feed.dispose();
  });

  // Why: a license refusal inside the worker, or a worker error, stops the
  // client; the feed must turn off and say so once.
  it.each([
    [
      'an init refusal',
      (w: ReturnType<typeof fakeWorker>) =>
        w.emit({ type: 'init-failed', message: 'license expired' }),
    ],
    ['a worker error', (w: ReturnType<typeof fakeWorker>) => w.onerror?.({})],
  ])('turns off after %s', (_name, stop) => {
    const logs = captureLogs();
    const { worker, feed, store } = setup();
    const checks = checkNotesOf(store);
    stop(worker);
    // The client reports the stop as one refused record: the feed is off
    // at once, and the stop is not recorded a second time as a check note.
    expect(logs.join('\n')).toMatch(/off: the correction worker stopped/);
    expect(checks).toHaveLength(0);
    feed.renderPose(51_000, [0, 0, 0]);
    expect(feed.isEnabled()).toBe(false);
    expect(feed.offerCapture(capture(52_000), { projection: PROJECTION })).toBe(
      false
    );
    store.dispatch(originReset(null));
    expect(resets(worker)).toHaveLength(0);
    expect(
      logs.filter((m) => /off: the correction worker stopped/.test(m))
    ).toHaveLength(1);
  });

  // Why: the capture must cross with its raw pose and projection, on the
  // capture clock; a malformed one is skipped, never thrown into the app.
  it('posts a capture with its pose, projection and depth', () => {
    const { worker, feed, store } = setup();
    const depth = {
      cameraPosition: [1, 1.5, -2],
      cameraRotation: [0, 0, 0, 1],
      projection: PROJECTION,
      points: [{ screenX: 0.5, screenY: 0.5, depthM: 2 }],
    };
    expect(
      feed.offerCapture(capture(40_000), { projection: PROJECTION, depth })
    ).toBe(true);
    const frame = worker.posted.find((m) => m.type === 'frame')!.frame as {
      t: number;
      position: number[];
      depth: { points: Float32Array } | null;
    };
    expect(frame.t).toBe(40_000);
    expect(frame.position).toEqual([1, 1.5, -2]);
    expect(Array.from(frame.depth!.points)).toEqual([0.5, 0.5, 2]);
    // The depth buffer is handed over, not copied; a reset carries nothing
    // to hand over.
    const at = worker.posted.findIndex((m) => m.type === 'frame');
    expect(worker.transfers[at]).toEqual([frame.depth!.points.buffer]);
    store.dispatch(originReset(null));
    const resetAt = worker.posted.findIndex((m) => m.type === 'reset');
    expect(resetAt).toBeGreaterThanOrEqual(0);
    expect(worker.transfers[resetAt]).toBeUndefined();
    expect(feed.offerCapture(capture(45_000), { projection: [1, 2, 3] })).toBe(
      false
    );
  });

  // Why: the recorder's captures carry no projection; the feed must use the
  // view projection of the render frames, and post nothing before it has one.
  it('uses the last render frame projection for a capture without one', () => {
    const { worker, feed } = setup();
    expect(feed.offerCapture(capture(40_000))).toBe(false);
    const viewProjection = PROJECTION.map((v, i) => (i === 0 ? 2 : v));
    feed.renderPose(40_100, [0, 1.5, 0], viewProjection);
    feed.renderPose(40_116, [0, 1.5, 0]);
    expect(feed.offerCapture(capture(40_050))).toBe(true);
    const frame = worker.posted.find((m) => m.type === 'frame')!.frame as {
      projection: number[];
    };
    expect(frame.projection[0]).toBe(2);
  });

  // Why: the recording keeps every refusal, drop, store and worker reset as
  // a revisit-check note, and the session log mirrors only the worker reset.
  it('records refused switches, refusals, drops and worker resets, and logs worker resets', () => {
    const logs = captureLogs();
    const { worker, store } = setup();
    const checks = checkNotesOf(store);
    const base = {
      t: 30_000,
      segment: 0,
      decodeMs: 0,
      extractMs: 0,
      matchMs: 0,
      solveMs: 0,
      features: 0,
      eligible: 0,
      candidates: 0,
      skipped: 0,
      accepted: 0,
    };
    worker.emit({
      type: 'check',
      record: {
        ...base,
        kind: 'solved',
        switch: 'refused',
        jumpM: 4.2,
        reason: 'jump too large',
      },
    });
    worker.emit({
      type: 'check',
      record: { ...base, kind: 'reset', segment: 1, reason: 'pose jump' },
    });
    // A refusal is not always about a capture: a solve whose node count
    // does not match is refused too.
    worker.emit({
      type: 'check',
      record: { ...base, kind: 'refused', reason: 'node count mismatch' },
    });
    worker.emit({
      type: 'check',
      record: { ...base, kind: 'dropped', reason: 'queue full' },
    });
    worker.emit({ type: 'check', record: { ...base, kind: 'stored' } });
    expect(checks).toHaveLength(5);
    expect(checks[0]!.detail).toMatchObject({
      kind: 'solved',
      switch: 'refused',
      jumpM: 4.2,
      reason: 'jump too large',
    });
    expect(checks[1]!.detail).toMatchObject({
      kind: 'reset',
      segment: 1,
      reason: 'pose jump',
    });
    expect(checks[2]!.detail).toMatchObject({
      kind: 'refused',
      reason: 'node count mismatch',
    });
    expect(checks[3]!.detail).toMatchObject({
      kind: 'dropped',
      reason: 'queue full',
    });
    expect(checks[4]!.detail).toMatchObject({ kind: 'stored', segment: 0 });
    expect(logs).toEqual(['reset by the worker, segment 1: pose jump']);
  });

  const RECORD = {
    t: 30_000,
    segment: 0,
    decodeMs: 31.4,
    extractMs: 52.1,
    matchMs: 80.25,
    solveMs: 0,
    features: 412,
    eligible: 9,
    candidates: 6,
    skipped: 1,
    accepted: 2,
    lagMs: 140,
  };

  // Why: the field test reads the stage times, the lag and the counts of
  // every check from the recording's revisit-check notes, without crowding
  // the session log with per-capture lines.
  it('records checked, throttled and solved records as notes without logging them', () => {
    const logs = captureLogs();
    const { worker, store } = setup();
    const checks = checkNotesOf(store);
    worker.emit({ type: 'check', record: { ...RECORD, kind: 'checked' } });
    worker.emit({ type: 'check', record: { ...RECORD, kind: 'throttled' } });
    worker.emit({
      type: 'check',
      record: { ...RECORD, kind: 'solved', switch: 'held', solveMs: 12.5 },
    });
    worker.emit({
      type: 'check',
      record: {
        ...RECORD,
        kind: 'solved',
        switch: 'switched',
        jumpM: 1.234,
        generation: 3,
        solveMs: 20,
      },
    });
    expect(checks).toHaveLength(4);
    expect(checks[0]!.detail).toEqual({ ...RECORD, kind: 'checked' });
    expect(checks[1]!.detail).toEqual({ ...RECORD, kind: 'throttled' });
    expect(checks[2]!.detail).toEqual({
      ...RECORD,
      kind: 'solved',
      switch: 'held',
      solveMs: 12.5,
    });
    expect(checks[3]!.detail).toEqual({
      ...RECORD,
      kind: 'solved',
      switch: 'switched',
      jumpM: 1.234,
      generation: 3,
      solveMs: 20,
    });
    expect(logs).toEqual([]);
  });

  // Why: the Investigation test reads the records out of the zip; they
  // reach it only as recorded actions, JSON-safe and flat.
  it('records every check record into the store as a diagnostics note', () => {
    const { worker, store, setClock } = setup();
    const seen: UnknownAction[] = [];
    const dispatch = store.dispatch;
    store.dispatch = ((a: UnknownAction) => {
      seen.push(a);
      return dispatch(a);
    }) as typeof store.dispatch;
    setClock(30_500);
    worker.emit({
      type: 'check',
      record: { ...RECORD, kind: 'solved', switch: 'held' },
    });
    const notes = seen.filter((a) => a.type === 'diagnostics/note');
    expect(notes).toHaveLength(1);
    const payload = (
      notes[0] as unknown as {
        payload: {
          kind: string;
          atMs: number;
          detail: Record<string, unknown>;
        };
      }
    ).payload;
    expect(payload.kind).toBe('revisit-check');
    expect(payload.atMs).toBe(30_500);
    expect(payload.detail).toEqual({
      ...RECORD,
      kind: 'solved',
      switch: 'held',
    });
    expect(JSON.parse(JSON.stringify(payload))).toEqual(payload);
  });

  // Why: an analysis of a recording must tell which checks came before
  // and after each worker reset, and the final stats give only their
  // count. Every reset the client counts, the app's and the client's own
  // (a pose jump), must reach the recording as a note at its time, one per
  // counted reset.
  it('records one reset note per reset the client counts, at its time', () => {
    const { store, feed, setClock } = setup();
    const seen: UnknownAction[] = [];
    const dispatch = store.dispatch;
    store.dispatch = ((a: UnknownAction) => {
      seen.push(a);
      return dispatch(a);
    }) as typeof store.dispatch;
    setClock(61_000);
    store.dispatch(originReset(null)); // the app's reset
    setClock(70_100);
    feed.renderPose(70_000, [0, 1.5, 0]);
    feed.renderPose(70_033, [8, 1.5, 0]); // the client's own: a pose jump
    const resetNotes = seen
      .filter((a) => a.type === 'diagnostics/note')
      .map(
        (a) =>
          (a as unknown as { payload: { kind: string; atMs: number } }).payload
      )
      .filter((p) => p.kind === 'revisit-reset');
    expect(resetNotes).toEqual([
      {
        kind: 'revisit-reset',
        atMs: 61_000,
        detail: { t: 61_000, reason: 'odometry frame moved', resets: 1 },
      },
      {
        kind: 'revisit-reset',
        atMs: 70_100,
        detail: { t: 70_000, reason: 'pose jump', resets: 2 },
      },
    ]);
    expect(resetNotes).toHaveLength(feed.statsDetail()!.workerResets as number);
  });

  // Why: the client counts a reset before it posts it, so a post that
  // throws (a worker gone) still leaves a counted reset; the notes must
  // follow the count, or their number no longer matches the stats.
  it('records the reset note even when posting the reset throws', () => {
    const { worker, store, feed, setClock } = setup();
    const notes = resetNotesOf(store);
    worker.throwOnReset = true;
    setClock(61_000);
    try {
      store.dispatch(originReset(null));
    } catch {
      // Whether the throw reaches the dispatcher is the client's business.
    }
    expect(notes).toEqual([
      expect.objectContaining({
        detail: { t: 61_000, reason: 'odometry frame moved', resets: 1 },
      }),
    ]);
    expect(notes).toHaveLength(feed.statsDetail()!.workerResets as number);
  });

  // Why: posted, throttled and skipped captures are what tell a dead
  // feature from a quiet one; statsDetail must carry them and each skip
  // reason is logged once to avoid flooding the session log.
  it('counts posted, depth-paired, throttled and skipped captures in statsDetail', () => {
    const logs = captureLogs();
    const { feed } = setup();
    const depth = {
      cameraPosition: [1, 1.5, -2],
      cameraRotation: [0, 0, 0, 1],
      projection: PROJECTION,
      points: [{ screenX: 0.5, screenY: 0.5, depthM: 2 }],
    };
    expect(feed.offerCapture(capture(39_000))).toBe(false); // no projection yet
    expect(
      feed.offerCapture(capture(40_000), { projection: PROJECTION, depth })
    ).toBe(true);
    expect(feed.offerCapture(capture(40_500), { projection: PROJECTION })).toBe(
      false
    ); // throttled
    expect(feed.offerCapture(capture(43_000), { projection: PROJECTION })).toBe(
      true
    );
    feed.offerCapture(capture(46_000), { projection: [1, 2, 3] });
    feed.offerCapture(capture(49_000), { projection: [1, 2, 3] });
    expect(feed.statsDetail()).toMatchObject({
      posted: 2,
      throttled: 1,
      corrections: 0,
      workerResets: 0,
      postedWithDepth: 1,
      postedWithoutDepth: 1,
      skipped: 3,
      'skipped:no-projection-yet': 1,
      'skipped:malformed': 2,
    });
    // A malformed capture is logged once, not once per capture.
    expect(
      logs.filter((m) => /skipped capture \(malformed\)/.test(m))
    ).toHaveLength(1);
    expect(
      logs.filter((m) => /skipped capture \(no projection yet\)/.test(m))
    ).toHaveLength(1);
  });

  // Why: the reducer ignores a correction while the store has no GPS zero;
  // the log must not claim a switch the store never took.
  it('says so when the store did not take a correction', () => {
    const logs = captureLogs();
    const worker = fakeWorker();
    const feed = createRevisitCorrectionFeed({
      createWorker: () => worker,
      licenseKey: 'k',
      now: () => 50_000,
    });
    worker.emit({ type: 'ready' });
    const store = configureStore({
      reducer: { gpsData: gpsDataReducer, odometryFrame: odometryFrameReducer },
      middleware: (d) => d({ serializableCheck: false, immutableCheck: false }),
    });
    feed.attach(store);
    const { source: _s, ...wire } = CORRECTION;
    worker.emit({ type: 'correction', correction: wire });
    expect(selectRevisitCorrection(store.getState())).toBeNull();
    expect(logs.join('\n')).toMatch(/switch 1 .*\nnot stored: no GPS zero yet/);
  });

  // Why: the XR view's projection array is the platform's; a reference kept
  // past the frame may change under the next capture.
  it('keeps its own copy of the render frame projection', () => {
    const { worker, feed } = setup();
    const live = new Float32Array(PROJECTION);
    feed.renderPose(40_100, [0, 1.5, 0], live);
    live[0] = 9;
    expect(feed.offerCapture(capture(40_150))).toBe(true);
    const frame = worker.posted.find((m) => m.type === 'frame')!.frame as {
      projection: number[];
    };
    expect(frame.projection[0]).toBe(1);
  });
});

describe('startRevisitCorrectionFeed (XR frames)', () => {
  // The frame loop reads the viewer pose once and hands it over: a second
  // read would be wasted work on the recording hot path.
  const frameReadOnce = {
    getViewerPose: () => {
      throw new Error('the viewer pose was read a second time');
    },
  } as unknown as XRFrame;

  // Why: every render frame's raw position must reach the client on the
  // capture clock, so the client can see a platform jump.
  it('feeds each XR frame, with the pose the loop read, on the capture clock', () => {
    const worker = fakeWorker();
    const feed = startRevisitCorrectionFeed({
      createWorker: () => worker,
      licenseKey: 'k',
      timeOriginMs: 1_000_000,
      now: () => 0,
    });
    const tick = (elapsedS: number, x: number) =>
      runXrFrameUpdates({
        frame: frameReadOnce,
        referenceSpace: {} as XRReferenceSpace,
        session: {} as XRSession,
        pose: {
          views: [
            {
              transform: {
                position: { x, y: 1.5, z: 0 },
                orientation: { x: 0, y: 0, z: 0, w: 1 },
              },
              projectionMatrix: new Float32Array(PROJECTION),
            },
          ],
        } as unknown as XRViewerPose,
        dt: 0.033,
        elapsed: elapsedS,
      });
    tick(10, 0);
    tick(10.033, 0.01);
    tick(10.066, 8); // an 8 m jump in one frame
    const reset = resets(worker);
    expect(reset).toHaveLength(1);
    expect(reset[0]!.reason).toBe('pose jump');
    expect(reset[0]!.t).toBeCloseTo(1_010_033, 6);
    // The view's projection came along: a capture can be offered bare.
    expect(feed.offerCapture(capture(1_010_070))).toBe(true);
    feed.dispose();
    tick(10.1, 0);
    expect(worker.terminated).toBe(true);
  });

  /** One XR frame whose handed-over viewer pose comes from `read`. */
  const frameWith = (read: () => unknown) =>
    runXrFrameUpdates({
      frame: frameReadOnce,
      referenceSpace: {} as XRReferenceSpace,
      session: {} as XRSession,
      get pose() {
        return read() as XRViewerPose | null;
      },
      dt: 0.033,
      elapsed: 1,
    });
  const POSE = {
    views: [
      {
        transform: {
          position: { x: 0, y: 1.5, z: 0 },
          orientation: { x: 0, y: 0, z: 0, w: 1 },
        },
        projectionMatrix: new Float32Array(PROJECTION),
      },
    ],
  };

  // Why: once the client stopped (a license refusal), every frame's pose
  // would be taken and converted only to be thrown away, 60 times a second
  // for the rest of the session.
  it('reads no viewer pose once the feed stopped', () => {
    const worker = fakeWorker();
    const feed = startRevisitCorrectionFeed({
      createWorker: () => worker,
      licenseKey: 'k',
      now: () => 0,
    });
    let reads = 0;
    const read = () => {
      reads++;
      return POSE;
    };
    frameWith(read);
    expect(reads).toBe(1);
    worker.emit({ type: 'init-failed', message: 'license expired' });
    frameWith(read);
    frameWith(read);
    expect(reads).toBe(1);
    feed.dispose();
  });
});

describe('revisit correction feed: what a recording keeps', () => {
  const { source: _s, ...WIRE } = CORRECTION;
  /** The tuning as the note keeps it: a limit of Infinity as the string. */
  const asKept = (tuning: object) =>
    Object.fromEntries(
      Object.entries(tuning).map(([k, v]) => [
        k,
        typeof v === 'number' && !Number.isFinite(v) ? String(v) : v,
      ])
    );

  function withSwitches(store = newStore()) {
    const worker = fakeWorker();
    let clock = 50_000;
    const switches: RevisitSwitchEvent[] = [];
    const feed = createRevisitCorrectionFeed({
      createWorker: () => worker,
      licenseKey: 'test-key',
      now: () => clock,
      onSwitch: (e) => switches.push(e),
    });
    worker.emit({ type: 'ready' });
    return {
      worker,
      feed,
      store,
      switches,
      advance: (ms: number) => {
        clock += ms;
      },
      at: () => clock,
    };
  }

  // Why: the cost of a switch on the phone is the dispatch plus every
  // store listener it runs, the tile re-placement among them; applyMs must
  // cover both, and say the correction was stored.
  it('reports a stored switch with the time its dispatch took', () => {
    const { worker, feed, store, switches, advance, at } = withSwitches();
    feed.attach(store);
    // A listener that takes 7 ms, as the re-placement would.
    store.subscribe(() => advance(7));
    const t = at();
    worker.emit({ type: 'correction', correction: WIRE });
    expect(switches).toEqual([
      {
        generation: 1,
        segment: 0,
        jumpM: CORRECTION.jumpM,
        t,
        tSwitch: CORRECTION.tSwitch,
        outcome: 'stored',
        reason: null,
        applyMs: 7,
      },
    ]);
  });

  // Why: applyMs is the field measure of what a correction costs; the
  // feed's own log line (mirrored into the session log, which can be slow on
  // a phone) is not part of that cost and must not inflate it.
  it('leaves the switch log line out of applyMs', () => {
    const { worker, feed, store, switches, advance } = withSwitches();
    feed.attach(store);
    store.subscribe(() => advance(7));
    const unsubscribe = subscribeToLogs((e) => {
      if (e.message.includes('switch 1')) advance(50);
    });
    try {
      worker.emit({ type: 'correction', correction: WIRE });
    } finally {
      unsubscribe();
    }
    expect(switches[0]).toMatchObject({ outcome: 'stored', applyMs: 7 });
  });

  // Why: a correction the page drops or cannot store is still a switch the
  // page received; the recording must say what came of it and why.
  it('reports a dropped switch and a not-stored one with their reasons', () => {
    const noZero = configureStore({
      reducer: { gpsData: gpsDataReducer, odometryFrame: odometryFrameReducer },
      middleware: (d) => d({ serializableCheck: false, immutableCheck: false }),
    });
    const a = withSwitches(noZero);
    a.feed.attach(noZero);
    a.worker.emit({ type: 'correction', correction: WIRE });
    expect(a.switches[0]).toMatchObject({
      outcome: 'not-stored',
      reason: 'no GPS zero yet',
    });
    expect(typeof a.switches[0]!.applyMs).toBe('number');

    const b = withSwitches();
    b.worker.emit({ type: 'correction', correction: WIRE });
    expect(b.switches[0]).toMatchObject({
      outcome: 'not-stored',
      reason: 'no recording attached',
      applyMs: null,
    });

    const c = withSwitches();
    c.feed.attach(c.store);
    c.advance(-25_000); // the reset at 25 s
    c.store.dispatch(originReset(null));
    // A segment the worker started before the reset reached it.
    const { source: _u, ...inFlight } = correctionOf(
      [
        [15_000, 0, 0, 0, 0],
        [20_000, 0.4, 0, 0.1, 2],
      ],
      { segment: 1, generation: 2 }
    );
    c.worker.emit({ type: 'correction', correction: inFlight });
    expect(c.switches[0]).toMatchObject({
      generation: 2,
      outcome: 'dropped',
      reason: 'solved before the last reset',
      applyMs: null,
    });
    for (const x of [a, b, c]) x.feed.dispose();
  });

  // Why: a recording stores the feed's stats as numbers, with one key per
  // skip reason, so analysis reads them directly from the revisit-stats note.
  it('gives the stats detail as numbers', () => {
    const { feed } = setup();
    expect(feed.offerCapture(capture(51_000))).toBe(false);
    const detail = feed.statsDetail();
    expect(detail).toMatchObject({
      posted: 0,
      corrections: 0,
      workerResets: 0,
      postedWithDepth: 0,
      postedWithoutDepth: 0,
      skipped: 1,
      'skipped:no-projection-yet': 1,
      stopped: null,
    });
  });

  // Why: a recording must say whether the worker ran and with which
  // tuning, so two recordings can be compared; the tuning goes as one
  // opaque value, so this code names none of its fields.
  it('gives the start and the effective tuning as a config detail', () => {
    const worker = fakeWorker();
    const feed = createRevisitCorrectionFeed({
      createWorker: () => worker,
      licenseKey: 'secret-key',
    });
    const detail = feed.configDetail();
    expect(detail.started).toBe(true);
    expect(detail.reason).toBeNull();
    expect(JSON.parse(detail.tuning as string)).toEqual(
      asKept(REVISIT_TUNING_DEFAULTS)
    );
    expect(String(detail.tuning)).not.toContain('secret-key');
    feed.dispose();

    // A tuning the client refuses: off, with the client's reason and the
    // tuning that was asked for.
    const [key] = Object.keys(REVISIT_TUNING_DEFAULTS);
    const refused = createRevisitCorrectionFeed({
      createWorker: () => fakeWorker(),
      licenseKey: 'k',
      tuning: { [key!]: 12_345 },
    });
    const off = refused.configDetail();
    expect(off.started).toBe(false);
    expect(String(off.reason)).toMatch(/did not start/);
    expect(JSON.parse(off.tuning as string)).toEqual(
      asKept({ ...REVISIT_TUNING_DEFAULTS, [key!]: 12_345 })
    );

    const none = createRevisitCorrectionFeed({
      createWorker: () => null,
      licenseKey: 'k',
    });
    expect(none.configDetail()).toMatchObject({ started: false });
    expect(String(none.configDetail().reason)).toMatch(/no worker/);
    expect(none.statsDetail()).toBeNull();
  });

  // Why: the session log is what a field tester reads next to the app's
  // other lines; switches, resets, skips and the session end belong there,
  // the per-capture check lines (already notes) do not.
  it('mirrors switch, reset, skip and stop lines into the app log, not check lines', () => {
    const messages: string[] = [];
    const unsubscribe = subscribeToLogs((e) => messages.push(e.message));
    try {
      const { worker, feed, store, setClock } = setup();
      worker.emit({ type: 'correction', correction: WIRE });
      setClock(61_000);
      store.dispatch(originReset(null));
      feed.offerCapture(capture(62_000));
      const checked = {
        kind: 'checked',
        t: 62_000,
        segment: 1,
        decodeMs: 1,
        extractMs: 2,
        matchMs: 3,
        solveMs: 0,
        features: 100,
        eligible: 2,
        candidates: 2,
        skipped: 0,
        accepted: 0,
      } as const;
      worker.emit({ type: 'check', record: checked });
      // The worker's own reset arrives as a check record but is a reset.
      worker.emit({
        type: 'check',
        record: { ...checked, kind: 'reset', segment: 2, reason: 'pose gap' },
      });
      feed.dispose();
      const text = messages.join('\n');
      expect(text).toMatch(/switch 1 \(segment 0\)/);
      expect(text).toMatch(/reset: odometry frame moved/);
      expect(text).toMatch(/reset by the worker, segment 2: pose gap/);
      expect(text).toMatch(/skipped capture \(no projection yet\)/);
      expect(text).toMatch(/session end/);
      expect(text).not.toMatch(/checked at/);
    } finally {
      unsubscribe();
    }
  });
});
