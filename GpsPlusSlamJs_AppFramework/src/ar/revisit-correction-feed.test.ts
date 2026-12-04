import '../test-setup';
import { afterEach, describe, expect, it } from 'vitest';
import { configureStore, type UnknownAction } from '@reduxjs/toolkit';
import {
  arLoopClosureDetected,
  gpsDataReducer,
  odometryTrackingRestarted,
  setZeroPos,
  type RevisitWorkerLike,
} from 'gps-plus-slam-js';
import { SEGMENTING_ACTION_TYPES } from '../state/segmenting-actions';
import {
  createRevisitCorrectionFeed,
  startRevisitCorrectionFeed,
  type RevisitCaptureLike,
} from './revisit-correction-feed';
import { odometryFrameReducer } from '../state/odometry-frame-slice';
import { originReset } from '../state/tracking-slice';
import { clearXrFrameUpdates, runXrFrameUpdates } from './xr-frame-loop';
import { correctionOf } from '../test-utils/revisit-correction-fixtures';
import { selectRevisitCorrection } from './revisit-correction-registry';

/** A worker stand-in: keeps what is posted, plays back what the worker would send. */
function fakeWorker() {
  const posted: { type: string; [k: string]: unknown }[] = [];
  const worker: RevisitWorkerLike & {
    posted: typeof posted;
    terminated: boolean;
    emit(data: unknown): void;
  } = {
    posted,
    terminated: false,
    onmessage: null,
    onerror: null,
    postMessage(message) {
      posted.push(message as (typeof posted)[number]);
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

/** The log lines without the stats line `logText` appends. */
const eventLines = (text: string) =>
  text.split('\n').filter((l) => !l.startsWith('stats:'));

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

afterEach(() => clearXrFrameUpdates());

describe('createRevisitCorrectionFeed', () => {
  // Why: the correction must reach the store, which is what records it and
  // what the registry re-places from.
  it('dispatches a posted correction into the store', () => {
    const { worker, store, feed } = setup();
    const { source: _s, ...wire } = CORRECTION;
    worker.emit({ type: 'correction', correction: wire });
    expect(selectRevisitCorrection(store.getState())?.generation).toBe(1);
    expect(feed.logText()).toMatch(
      /switch 1 \(segment 0\): jump 1\.00 m, 2 of 3 edges/
    );
  });

  // Why: the raw frame moves on a tracking restart, a relocalization or a
  // reference-space reset; the worker must start a new segment at that time.
  it('resets the segment on a frame move, at the capture clock', () => {
    const { worker, store, setClock, feed } = setup();
    setClock(61_000);
    store.dispatch(originReset(null));
    expect(resets(worker)).toEqual([
      { type: 'reset', reason: 'odometry frame moved', t: 61_000 },
    ]);
    store.dispatch(setZeroPos({ lat: 47.5, lon: 8.7 })); // no move
    expect(resets(worker)).toHaveLength(1);
    expect(feed.logText()).toMatch(/reset: odometry frame moved/);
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
    const { worker, store, setClock, feed } = setup();
    setClock(25_000);
    store.dispatch(originReset(null));
    // Old segment: the client refuses it before the feed sees it, so its
    // counter of delivered corrections stays at 0.
    const { source: _s, ...wire } = CORRECTION;
    worker.emit({ type: 'correction', correction: wire });
    expect(feed.stats()?.corrections).toBe(0);
    expect(selectRevisitCorrection(store.getState())).toBeNull();
    expect(feed.logText()).not.toMatch(/switch 1 /);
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
    expect(feed.logText()).toMatch(/dropped correction 2/);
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
    feed.attach(next);
    expect(resets(worker).map((m) => m.reason)).toEqual(['new recording']);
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
    const { worker, feed } = setup();
    feed.dispose();
    feed.dispose();
    expect(worker.terminated).toBe(true);
    expect(feed.isEnabled()).toBe(false);
    expect(feed.logText().match(/session end/g)).toHaveLength(1);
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
    const feed = createRevisitCorrectionFeed({ createWorker, licenseKey: 'k' });
    expect(feed.isEnabled()).toBe(false);
    expect(feed.offerCapture(capture(1), { projection: PROJECTION })).toBe(
      false
    );
    expect(feed.stats()).toBeNull();
    expect(feed.logText()).toMatch(/off: the correction worker did not start/);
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
    const { worker, feed, store } = setup();
    stop(worker);
    // The client reports the stop as one refused record: the feed is off
    // at once, and the stop is not logged a second time as a refusal.
    expect(feed.logText()).toMatch(/off: the correction worker stopped/);
    expect(feed.logText()).not.toMatch(/refused at/);
    feed.renderPose(51_000, [0, 0, 0]);
    expect(feed.isEnabled()).toBe(false);
    expect(feed.offerCapture(capture(52_000), { projection: PROJECTION })).toBe(
      false
    );
    store.dispatch(originReset(null));
    expect(resets(worker)).toHaveLength(0);
    expect(
      feed.logText().match(/off: the correction worker stopped/g)
    ).toHaveLength(1);
  });

  // Why: the capture must cross with its raw pose and projection, on the
  // capture clock; a malformed one is skipped, never thrown into the app.
  it('posts a capture with its pose, projection and depth', () => {
    const { worker, feed } = setup();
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

  // Why: the copy log lists refusals and the worker's own resets.
  it('logs refused switches and worker resets', () => {
    const { worker, feed } = setup();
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
    const text = feed.logText();
    expect(text).toMatch(/refused a switch of 4\.20 m: jump too large/);
    expect(text).toMatch(/reset by the worker, segment 1: pose jump/);
    expect(text).toMatch(/refused at [0-9:.]+: node count mismatch/);
    expect(text).toMatch(/dropped capture at [0-9:.]+: queue full/);
    expect(text).toMatch(/stored at [0-9:.]+ seg 0/);
    expect(eventLines(text)).toHaveLength(5);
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
  // every check from the log; a log of switches only cannot give them.
  it('logs one compact line per checked, throttled and solved record', () => {
    const { worker, feed } = setup();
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
    const lines = eventLines(feed.logText());
    expect(lines).toHaveLength(4);
    expect(lines[0]).toMatch(
      /checked at [0-9:.]+ seg 0: decode 31\.4 extract 52\.1 match 80\.3 solve 0\.0 ms, lag 140 ms, 412 features, 9 eligible 6 compared 1 skipped, 2 accepted/
    );
    expect(lines[1]).toMatch(/throttled at [0-9:.]+ seg 0: decode 31\.4/);
    expect(lines[2]).toMatch(
      /solved \(held\) at [0-9:.]+ seg 0: .*solve 12\.5 ms/
    );
    expect(lines[3]).toMatch(/solved \(switched, generation 3, jump 1\.23 m\)/);
  });

  // Why: the M7 Investigation test reads the records out of the zip; they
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

  // Why: posted, throttled and skipped captures are what tell a dead
  // feature from a quiet one; the copy log must carry them.
  it('appends a stats line with the client counters and the skips', () => {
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
    const text = feed.logText();
    const stats = text.split('\n').at(-1)!;
    expect(stats).toBe(
      'stats: posted 2, throttled 1, corrections 0, worker resets 0, ' +
        'posted with depth 1, without depth 1, ' +
        'skipped: no projection yet 1, malformed 2'
    );
    // A malformed capture is logged once, not once per capture.
    expect(text.match(/skipped capture \(malformed\)/g)).toHaveLength(1);
  });

  // Why: the reducer ignores a correction while the store has no GPS zero;
  // the log must not claim a switch the store never took.
  it('says so when the store did not take a correction', () => {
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
    expect(feed.logText()).toMatch(
      /switch 1 .*\n.*not stored: no GPS zero yet/
    );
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

  // Why: the log is bounded; a long session must not grow it without end.
  it('keeps at most maxLogLines lines', () => {
    const worker = fakeWorker();
    const feed = createRevisitCorrectionFeed({
      createWorker: () => worker,
      licenseKey: 'k',
      maxLogLines: 2,
      now: () => 1,
    });
    const store = newStore();
    feed.attach(store);
    for (let i = 0; i < 5; i++) store.dispatch(originReset(null));
    expect(eventLines(feed.logText())).toHaveLength(2);
    // The default holds a long session's check lines (one per 2 s capture).
    const roomy = createRevisitCorrectionFeed({
      createWorker: () => fakeWorker(),
      licenseKey: 'k',
      now: () => 1,
    });
    const busy = newStore();
    roomy.attach(busy);
    for (let i = 0; i < 3100; i++) busy.dispatch(originReset(null));
    expect(eventLines(roomy.logText())).toHaveLength(3000);
    expect(() =>
      createRevisitCorrectionFeed({
        createWorker: () => worker,
        licenseKey: 'k',
        maxLogLines: 0,
      })
    ).toThrow(RangeError);
  });
});

describe('startRevisitCorrectionFeed (XR frames)', () => {
  // Why: every render frame's raw position must reach the client on the
  // capture clock, so the client can see a platform jump.
  it('feeds each XR frame on the capture clock', () => {
    const worker = fakeWorker();
    const feed = startRevisitCorrectionFeed({
      createWorker: () => worker,
      licenseKey: 'k',
      timeOriginMs: 1_000_000,
      now: () => 0,
    });
    const tick = (elapsedS: number, x: number) =>
      runXrFrameUpdates({
        frame: {
          getViewerPose: () => ({
            views: [
              {
                transform: {
                  position: { x, y: 1.5, z: 0 },
                  orientation: { x: 0, y: 0, z: 0, w: 1 },
                },
                projectionMatrix: new Float32Array(PROJECTION),
              },
            ],
          }),
        } as unknown as XRFrame,
        referenceSpace: {} as XRReferenceSpace,
        session: {} as XRSession,
        pose: null,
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

  /** One XR frame whose viewer pose comes from `read`. */
  const frameWith = (read: () => unknown) =>
    runXrFrameUpdates({
      frame: { getViewerPose: read } as unknown as XRFrame,
      referenceSpace: {} as XRReferenceSpace,
      session: {} as XRSession,
      pose: null,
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
  // would be read only to be thrown away, 60 times a second for the rest
  // of the session.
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

  // Why: an unreadable pose usually lasts many frames; one line per frame
  // would push every useful line out of the bounded log.
  it('logs one line per run of unreadable frames', () => {
    const feed = startRevisitCorrectionFeed({
      createWorker: () => fakeWorker(),
      licenseKey: 'k',
      now: () => 0,
    });
    const broken = () => {
      throw new Error('InvalidStateError');
    };
    frameWith(broken);
    frameWith(broken);
    frameWith(broken);
    const unreadable = () =>
      eventLines(feed.logText()).filter((l) => l.includes('unreadable'));
    expect(unreadable()).toHaveLength(1);
    expect(unreadable()[0]).toMatch(/InvalidStateError/);
    frameWith(() => POSE);
    frameWith(broken);
    expect(unreadable()).toHaveLength(2);
    feed.dispose();
  });
});
