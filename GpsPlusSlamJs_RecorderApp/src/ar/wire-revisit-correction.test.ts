/**
 * The RecorderApp revisit correction, through the real recorder store, the
 * real framework feed and registry and a fake worker that plays back what
 * the library's worker would post. The exact re-placement is the
 * registry's own test; here the wiring is pinned: off means nothing runs,
 * captures and depth reach the worker, a correction is recorded with the
 * session and moves the tiles placed before it, a new recording and the
 * session end are followed.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import type { RevisitCorrectionFeedOptions } from 'gps-plus-slam-app-framework/ar/revisit-correction-feed';
import { startSession } from 'gps-plus-slam-app-framework/state/recording-slice';
import {
  resetSlamAppState,
  setZeroPos,
} from 'gps-plus-slam-app-framework/state';
import {
  clearXrFrameUpdates,
  runXrFrameUpdates,
} from 'gps-plus-slam-app-framework/ar/xr-frame-loop';
import { selectRevisitCorrection } from 'gps-plus-slam-app-framework/ar/revisit-correction-registry';
import { originReset } from 'gps-plus-slam-app-framework/state/tracking-slice';
import type { DepthSample } from 'gps-plus-slam-app-framework/types/ar-types';
import {
  recordDiagnostic,
  type DiagnosticNote,
} from 'gps-plus-slam-app-framework/state';
import type { StorageBackend } from 'gps-plus-slam-app-framework/storage/storage-backend';
import {
  createRecorderStore,
  type RecorderStore,
} from '../state/recorder-store';
import { createSessionLogCollector } from '../recording/session-log-collector';
import { DEFAULT_RECORDING_OPTIONS } from '../state/recording-options';
import {
  DEPTH_PAIR_WINDOW_MS,
  wireRevisitCorrection,
  type RevisitCorrectionWiring,
} from './wire-revisit-correction';

type RevisitWorkerLike = NonNullable<
  ReturnType<RevisitCorrectionFeedOptions['createWorker']>
>;
type RevisitCorrection = NonNullable<
  ReturnType<typeof selectRevisitCorrection>
>;

const T0 = 1_700_000_000_000;
const PROJECTION = Array.from({ length: 16 }, (_, i) => (i % 5 === 0 ? 1 : 0));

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

function spyBackend() {
  const writeAction = vi.fn<StorageBackend['writeAction']>(() =>
    Promise.resolve()
  );
  const backend: StorageBackend = {
    createSession: () => Promise.resolve({ sessionName: 's' }),
    listSessions: () => Promise.resolve([]),
    writeAction,
    writeFrame: () => Promise.resolve(),
    writeSessionMetadata: () => Promise.resolve(),
  };
  return { backend, writeAction };
}

function recordingStore(backend?: StorageBackend): RecorderStore {
  const store = createRecorderStore(backend ? { storageBackend: backend } : {});
  store.dispatch(
    startSession({ scenarioName: 'T', sessionName: 's', startTime: T0 })
  );
  store.dispatch(setZeroPos({ lat: 47.5, lon: 8.7 }));
  return store;
}

/** The wire form of a correction (the worker sends it without a source). */
function wire(
  nodes: readonly (readonly [number, number, number, number, number])[],
  generation = 1
): Omit<RevisitCorrection, 'source'> {
  return {
    generation,
    segment: 0,
    tSwitch: nodes[nodes.length - 1]![0],
    jumpM: 0.5,
    edges: 3,
    keptEdges: 2,
    nodeTimes: nodes.map((n) => n[0]),
    nodeMaps: nodes.flatMap((n) => [n[1], n[2], n[3], n[4]]),
  };
}

/**
 * The capture clock's base the XR frames are dated from: the real one, or
 * the one a test passes the wiring as `timeOriginMs`.
 */
let frameOrigin = performance.timeOrigin;

/** One XR frame at capture-clock time `t` (ms), camera at x, `dtMs` after the one before. */
function tick(t: number, x = 0, dtMs = 33) {
  runXrFrameUpdates({
    // The frame loop reads the viewer pose once and hands it over.
    frame: {} as XRFrame,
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
    dt: dtMs / 1000,
    elapsed: (t - frameOrigin) / 1000,
  });
}

const capture = (t: number) => ({
  timestamp: t,
  blob: new Blob([new Uint8Array([1, 2, 3])]),
  position: { x: 0, y: 1.5, z: 0 },
  rotation: { x: 0, y: 0, z: 0, w: 1 },
});

const depth = (t: number, withProjection = true, x = 0): DepthSample => ({
  timestamp: t,
  cameraPos: [x, 1.5, 0],
  cameraRot: [0, 0, 0, 1],
  points: [{ screenX: 0.5, screenY: 0.5, depthM: 2 }],
  ...(withProjection ? { projectionMatrix: PROJECTION as never } : {}),
});

let wiring: RevisitCorrectionWiring | null = null;
afterEach(() => {
  wiring?.dispose();
  wiring = null;
  clearXrFrameUpdates();
  frameOrigin = performance.timeOrigin;
});

function setup(
  store: RecorderStore = recordingStore(),
  now?: () => number,
  timeOriginMs?: number
) {
  const worker = fakeWorker();
  const arWorldGroup = new THREE.Group();
  wiring = wireRevisitCorrection({
    arWorldGroup,
    store,
    enabled: true,
    licenseKey: 'test-key',
    createWorker: () => worker,
    ...(now ? { now } : {}),
    ...(timeOriginMs !== undefined ? { timeOriginMs } : {}),
  });
  worker.emit({ type: 'ready' });
  return { worker, arWorldGroup, store, wiring };
}

const frames = (w: ReturnType<typeof fakeWorker>) =>
  w.posted.filter((m) => m.type === 'frame') as unknown as {
    frame: { depth: { cameraPosition: number[] } | null; t: number };
  }[];

describe('wireRevisitCorrection', () => {
  // Why: the feature is off by default and experimental; off must cost
  // nothing (no worker, no frame hook) and must not route any tile.
  it('off: no worker is made and nothing is routed', () => {
    const createWorker = vi.fn(() => fakeWorker());
    const off = wireRevisitCorrection({
      arWorldGroup: new THREE.Group(),
      store: recordingStore(),
      enabled: false,
      licenseKey: 'k',
      createWorker,
    });
    expect(createWorker).not.toHaveBeenCalled();
    expect(off.onPlaced).toBeUndefined();
    expect(() => {
      off.onCapture(capture(T0));
      off.onDepth(depth(T0));
      off.dispose();
    }).not.toThrow();
  });

  // Why: without a worker the feature is off, never run on the main
  // thread; the recording's revisit-config note must still say why.
  it('no worker: off, and the config note says so', () => {
    const off = wireRevisitCorrection({
      arWorldGroup: new THREE.Group(),
      store: recordingStore(),
      enabled: true,
      licenseKey: 'k',
      createWorker: () => null,
    });
    expect(off.onPlaced).toBeUndefined();
    const notes: Array<{ kind: string; detail: Record<string, unknown> }> = [];
    const rec = off.startRecording((note) => notes.push(note));
    rec?.finish();
    expect(notes).toEqual([
      expect.objectContaining({
        kind: 'revisit-config',
        detail: expect.objectContaining({
          started: false,
          reason: expect.stringMatching(/worker/i),
        }),
      }),
    ]);
  });

  // Why: the worker can only scale what it recognises with depth of the
  // same moment; a sample from another second, or one without its view's
  // projection, would mislead it and must not go along.
  it('passes the nearest depth sample only within the pairing window and with a projection', () => {
    const { worker, wiring: w } = setup();
    const t = T0 + 10_000;
    tick(t - 16);
    w.onDepth(depth(t - DEPTH_PAIR_WINDOW_MS));
    w.onCapture(capture(t));
    w.onDepth(depth(t + 5_000 - DEPTH_PAIR_WINDOW_MS - 1));
    w.onCapture(capture(t + 5_000));
    w.onDepth(depth(t + 10_000, false));
    w.onCapture(capture(t + 10_000));
    const posted = frames(worker);
    expect(posted).toHaveLength(3);
    expect(posted[0]!.frame.depth).not.toBeNull();
    expect(posted[1]!.frame.depth ?? null).toBeNull();
    expect(posted[2]!.frame.depth ?? null).toBeNull();
  });

  // Why: a capture reaches the wiring only after its encode, while depth
  // keeps arriving every 200 ms; the latest sample at delivery is from a
  // later camera pose than the image. The sample nearest the image's own
  // time must go along.
  it('pairs the depth sample nearest the capture time, not the latest', () => {
    const { worker, wiring: w } = setup();
    const t = T0 + 10_000;
    tick(t - 16);
    // Samples every 200 ms from 1 s before to 400 ms after the image; the
    // capture is delivered after the last of them (400 ms of latency).
    for (let i = 0; i <= 7; i++) w.onDepth(depth(t - 1_000 + i * 200, true, i));
    w.onCapture(capture(t + 10));
    const posted = frames(worker);
    expect(posted).toHaveLength(1);
    // Sample 5 is at t, the nearest to t + 10; sample 7 is the latest.
    expect(posted[0]!.frame.depth?.cameraPosition[0]).toBe(5);
  });

  // Why: the library's client checks a capture only when it comes at
  // least 0.9 ingest intervals after the last one it posted. A recording
  // with the default settings captures once a second, so a minute of it
  // must post 60 captures and hold none back, also when each capture
  // lands up to one 30 Hz frame early or late.
  it('a minute at the default image interval posts every capture to the worker', () => {
    const { worker, wiring: w } = setup();
    const notes: DiagnosticNote[] = [];
    const rec = w.startRecording((n) => notes.push(n));
    const { intervalMs } = DEFAULT_RECORDING_OPTIONS.images;
    const start = T0 + 10_000;
    tick(start - 16);
    let offered = 0;
    for (let t = 0; t < 60_000; t += intervalMs) {
      const frameJitter = offered % 2 === 0 ? 33 : -33;
      w.onCapture(capture(start + t + frameJitter));
      offered++;
    }
    rec?.finish();
    expect(offered).toBe(60);
    expect(frames(worker)).toHaveLength(60);
    expect(notes).toContainEqual(
      expect.objectContaining({
        kind: 'revisit-stats',
        detail: expect.objectContaining({ posted: 60, throttled: 0 }),
      })
    );
  });

  // Why: the correction must be recorded with the session (the zip is the
  // action log) and must move the tiles placed before it, while a tile
  // placed after its last node stays where it is.
  it('records the correction and re-places the earlier tile only', async () => {
    const { backend, writeAction } = spyBackend();
    const live = recordingStore(backend);
    const { worker, arWorldGroup, wiring: w } = setup(live);
    const early = new THREE.Object3D();
    const late = new THREE.Object3D();
    early.position.set(1, 0, -2);
    late.position.set(3, 0, 1);
    arWorldGroup.add(early, late);
    w.onPlaced!(early, T0 + 1_000);
    w.onPlaced!(late, T0 + 30_000);
    const earlyBefore = early.position.clone();
    const lateBefore = late.position.clone();

    worker.emit({
      type: 'correction',
      correction: wire([
        [T0 + 500, 0, 0, 0, 0],
        [T0 + 20_000, 0.8, 0, -0.4, 4],
      ]),
    });

    expect(early.position.distanceTo(earlyBefore)).toBeGreaterThan(0.1);
    expect(late.position.distanceTo(lateBefore)).toBeLessThan(1e-9);
    await live.flushPendingActionWrites();
    const recorded = writeAction.mock.calls
      .map(([a]) => a as { type: string; payload: unknown })
      .filter((a) => a.type === 'gpsData/revisitCorrectionReceived');
    expect(recorded).toHaveLength(1);
    // The check records travel in the zip too, as diagnostics notes.
    worker.emit({
      type: 'check',
      record: {
        kind: 'checked',
        t: T0 + 21_000,
        segment: 0,
        decodeMs: 1,
        extractMs: 2,
        matchMs: 3,
        solveMs: 0,
        features: 100,
        eligible: 2,
        candidates: 2,
        skipped: 0,
        accepted: 0,
      },
    });
    await live.flushPendingActionWrites();
    const notes = writeAction.mock.calls
      .map(([a]) => a as { type: string; payload: { kind: string } })
      .filter((a) => a.type === 'diagnostics/note');
    expect(notes.map((a) => a.payload.kind)).toContain('revisit-check');
    // The recorded payload replays into the same correction.
    const replay = recordingStore();
    replay.dispatch(JSON.parse(JSON.stringify(recorded[0])) as never);
    expect(selectRevisitCorrection(replay.getState())).toEqual(
      selectRevisitCorrection(live.getState())
    );
  });

  // Why: a reference-space reset moves the raw frame; tiles placed before
  // it must freeze and a held correction must not move them later.
  it('an origin reset freezes the tiles', () => {
    const store = recordingStore();
    const { worker, arWorldGroup, wiring: w } = setup(store);
    const tile = new THREE.Object3D();
    arWorldGroup.add(tile);
    w.onPlaced!(tile, T0 + 1_000);
    store.dispatch(originReset(null));
    expect(worker.posted.some((m) => m.type === 'reset')).toBe(true);
    worker.emit({
      type: 'correction',
      correction: wire([
        [T0 + 500, 0, 0, 0, 0],
        [T0 + 20_000, 0.8, 0, -0.4, 4],
      ]),
    });
    expect(tile.position.length()).toBeLessThan(1e-9);
  });

  // Why: a new recording resets the store; the corrections must go into
  // the new recording and the worker must start a new segment.
  // The worker's reset is stamped on the capture clock, pinned here to T0
  // so the correction's nodes (after T0) are not taken for pre-reset ones.
  it('attaches again at a new recording', () => {
    const { worker, store } = setup();
    vi.spyOn(performance, 'now').mockReturnValue(T0 - performance.timeOrigin);
    try {
      store.dispatch(resetSlamAppState());
      store.dispatch(
        startSession({ scenarioName: 'T', sessionName: 's2', startTime: T0 })
      );
      store.dispatch(setZeroPos({ lat: 47.5, lon: 8.7 }));
      expect(
        worker.posted.filter((m) => m.type === 'reset').map((m) => m.reason)
      ).toContain('new recording');
      // The worker answers the reset with a new segment.
      worker.emit({
        type: 'check',
        record: { kind: 'reset', t: T0, segment: 1 },
      });
      worker.emit({
        type: 'correction',
        correction: {
          ...wire([
            [T0 + 1_000, 0, 0, 0, 0],
            [T0 + 2_000, 0.1, 0, 0, 1],
          ]),
          segment: 1,
        },
      });
      expect(selectRevisitCorrection(store.getState())).not.toBeNull();
    } finally {
      vi.restoreAllMocks();
    }
  });

  // Why: the session end finishes any active recording's revisit notes,
  // stops the worker and freezes the tiles so late messages cannot move
  // tiles and no new recording starts after dispose.
  it('dispose finishes active notes, terminates the worker and freezes the tiles', () => {
    const { worker, arWorldGroup, wiring: w } = setup();
    const tile = new THREE.Object3D();
    arWorldGroup.add(tile);
    w.onPlaced!(tile, T0 + 1_000);
    const notes: DiagnosticNote[] = [];
    w.startRecording((n) => notes.push(n));
    w.dispose();
    expect(worker.terminated).toBe(true);
    expect(notes).toContainEqual(
      expect.objectContaining({ kind: 'revisit-stats' })
    );
    expect(w.startRecording((n) => notes.push(n))).toBeNull();
    worker.emit({
      type: 'correction',
      correction: wire([
        [T0 + 500, 0, 0, 0, 0],
        [T0 + 20_000, 0.8, 0, -0.4, 4],
      ]),
    });
    expect(tile.position.length()).toBeLessThan(1e-9);
    expect(() => w.dispose()).not.toThrow();
  });

  // Why: a tile the registry refuses (not under the group) is still drawn
  // and must never break the listener that placed it.
  it('a tile that cannot be registered is skipped without a throw', () => {
    const { wiring: w } = setup();
    expect(() => w.onPlaced!(new THREE.Object3D(), T0)).not.toThrow();
    expect(() => w.onPlaced!(new THREE.Object3D())).not.toThrow();
  });

  // Why: a frame tile is held by both corrections. The AR-space hook must
  // see every write the revisit correction makes (and the app's own first
  // write), each exactly once, or a relocalization is lost or applied twice;
  // a tile the revisit correction cannot take must still reach it.
  it('hands every tile write to the AR-space hook exactly once', () => {
    const worker = fakeWorker();
    const arWorldGroup = new THREE.Group();
    const arSpacePlaced = vi.fn();
    wiring = wireRevisitCorrection({
      arWorldGroup,
      store: recordingStore(),
      enabled: true,
      licenseKey: 'test-key',
      createWorker: () => worker,
      arSpacePlaced,
    });
    worker.emit({ type: 'ready' });
    const tile = new THREE.Object3D();
    arWorldGroup.add(tile);
    wiring.onPlaced!(tile, T0 + 1_000);
    expect(arSpacePlaced.mock.calls).toEqual([[tile, T0 + 1_000]]);
    worker.emit({
      type: 'correction',
      correction: wire([
        [T0 + 500, 0, 0, 0, 0],
        [T0 + 20_000, 0.8, 0, -0.4, 4],
      ]),
    });
    expect(arSpacePlaced.mock.calls).toEqual([
      [tile, T0 + 1_000],
      [tile, T0 + 1_000],
    ]);
    // Without a capture time, or not under the group: the hook alone.
    const undated = new THREE.Object3D();
    arWorldGroup.add(undated);
    wiring.onPlaced!(undated);
    const stray = new THREE.Object3D();
    wiring.onPlaced!(stray, T0);
    expect(arSpacePlaced.mock.calls.slice(2)).toEqual([
      [undated, undefined],
      [stray, T0],
    ]);
  });

  describe('recording notes', () => {
    /** The switch at T_SWITCH, on the capture clock (the fake Date). */
    const T_SWITCH = T0 + 20_000;
    const CORRECTION = () =>
      wire([
        [T0 + 500, 0, 0, 0, 0],
        [T0 + 20_000, 0.8, 0, -0.4, 4],
      ]);
    const CHECK = {
      kind: 'checked',
      t: T0 + 21_000,
      segment: 0,
      decodeMs: 1,
      extractMs: 2,
      matchMs: 3,
      solveMs: 0,
      features: 100,
      eligible: 2,
      candidates: 2,
      skipped: 0,
      accepted: 0,
    };
    const ofKind = (notes: readonly DiagnosticNote[], kind: string) =>
      notes.filter((n) => n.kind === kind);

    beforeEach(() => {
      vi.useFakeTimers({
        toFake: [
          'setTimeout',
          'clearTimeout',
          'setInterval',
          'clearInterval',
          'Date',
        ],
      });
      vi.setSystemTime(T_SWITCH);
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    /**
     * A wiring on the fake clock, with one tile placed before the switch.
     * Its frames are dated from a base that is not the page's own, passed as
     * `timeOriginMs`, so the frame windows hold only if the wiring and its
     * feed both date frames from that base.
     */
    function recording() {
      frameOrigin = T0 - 3_600_000;
      const t = setup(recordingStore(), () => Date.now(), frameOrigin);
      const tile = new THREE.Object3D();
      tile.position.set(1, 0, -2);
      t.arWorldGroup.add(tile);
      t.wiring.onPlaced!(tile, T0 + 1_000);
      const notes: DiagnosticNote[] = [];
      const applied: number[] = [];
      const rec = t.wiring.startRecording(
        (n) => notes.push(n),
        (ms) => applied.push(ms)
      );
      return { ...t, notes, applied, rec: rec! };
    }

    // Why: the field question is what a correction costs on the phone and
    // whether it shows as a hitch. The note must carry the dispatch and
    // re-placement time, what came of the correction and the longest frame
    // just before and just after it, and only once the second after passed.
    it('A correction accepted during a recording writes a revisit-switch note with applyMs, outcome and both frame windows', () => {
      const { worker, notes, applied } = recording();
      // Frames every 50 ms (a longer gap makes the client start a new
      // segment); the interval each reports is what the windows keep.
      const before: Record<number, number> = {
        [-1_500]: 300,
        [-500]: 40,
        [-100]: 80,
      };
      for (let dt = -1_500; dt < 0; dt += 50) {
        tick(T_SWITCH + dt, 0, before[dt] ?? 20);
      }
      worker.emit({ type: 'correction', correction: CORRECTION() });
      const after: Record<number, number> = { 300: 120, 700: 60, 1_500: 500 };
      const frameAfter = (dt: number) =>
        tick(T_SWITCH + dt, 0, after[dt] ?? 20);
      for (let dt = 50; dt < 1_000; dt += 50) {
        vi.advanceTimersByTime(50);
        frameAfter(dt);
      }
      vi.advanceTimersByTime(49);
      // Not written before the second after has passed.
      expect(ofKind(notes, 'revisit-switch')).toHaveLength(0);
      vi.advanceTimersByTime(1);
      for (let dt = 1_000; dt <= 1_500; dt += 50) {
        if (dt > 1_000) vi.advanceTimersByTime(50);
        frameAfter(dt);
      }

      const switches = ofKind(notes, 'revisit-switch');
      expect(switches).toHaveLength(1);
      const d = switches[0]!.detail;
      expect(d).toMatchObject({
        generation: 1,
        segment: 0,
        jumpM: 0.5,
        outcome: 'stored',
        reason: null,
        objectsReplaced: 1,
        beforeMaxFrameMs: 80,
        afterMaxFrameMs: 120,
        afterWindowMs: 1_000,
      });
      expect(typeof d.applyMs).toBe('number');
      expect(d.applyMs as number).toBeGreaterThanOrEqual(0);
      expect(switches[0]!.atMs).toBe(T_SWITCH + 1_000);
      // The perf sample counts it too.
      expect(applied).toEqual([d.applyMs]);
    });

    // Why: the correction's own switch time comes earlier than the page's
    // receive time (the worker solves it, then posts it). An analysis that
    // lines the switch up with the checks needs the switch time, and one
    // that reads the lag from solve to page needs both, each under its own
    // name.
    it('A revisit-switch note carries the receive time and the correction switch time apart', () => {
      const { worker, notes, rec } = recording();
      vi.advanceTimersByTime(2_500); // the page receives it 2.5 s later
      worker.emit({ type: 'correction', correction: CORRECTION() });
      rec.finish();
      const d = ofKind(notes, 'revisit-switch')[0]!.detail;
      expect(d.tReceived).toBe(T_SWITCH + 2_500);
      expect(d.tSwitch).toBe(T0 + 20_000);
    });

    // Why: a Stop in the second after a switch is common (the user stops
    // where the loop closed); the switch must still reach the zip, saying
    // how much of the second after it covered.
    it('A Stop 0.5 s after a switch still writes its note, with afterWindowMs 500', () => {
      const { worker, notes, rec } = recording();
      worker.emit({ type: 'correction', correction: CORRECTION() });
      // A long frame 1.1 s after the switch, delivered before the note is
      // written: past the second after, so not counted.
      tick(T_SWITCH + 1_100, 0, 900);
      vi.advanceTimersByTime(500);
      rec.finish();
      const switches = ofKind(notes, 'revisit-switch');
      expect(switches).toHaveLength(1);
      expect(switches[0]!.detail).toMatchObject({
        afterWindowMs: 500,
        // No frame fell in either window.
        beforeMaxFrameMs: null,
        afterMaxFrameMs: null,
      });
      // Stop also writes the last stats; nothing more comes after it.
      expect(ofKind(notes, 'revisit-stats')).toHaveLength(1);
      vi.advanceTimersByTime(120_000);
      expect(ofKind(notes, 'revisit-switch')).toHaveLength(1);
      expect(ofKind(notes, 'revisit-stats')).toHaveLength(1);
      expect(() => rec.finish()).not.toThrow();
    });

    // Why: a field log must show the switches, resets and skips between
    // the app's other lines; the check lines are many (one per capture)
    // and already stored as diagnostic entries, so they stay out of it.
    it('A switch line reaches the session log; a check line does not', () => {
      const { worker } = setup(recordingStore(), () => Date.now());
      const collector = createSessionLogCollector();
      try {
        worker.emit({ type: 'correction', correction: CORRECTION() });
        worker.emit({ type: 'check', record: CHECK });
        const text = collector.text();
        expect(text).toMatch(/switch 1 \(segment 0\)/);
        expect(text).not.toMatch(/checked at/);
      } finally {
        collector.close();
      }
    });

    // Why: the notes go into the recording that runs; a new recording on
    // the same store must get its own config and stats, and the switch of
    // the first must stay in the first.
    it('records switch, stats and config notes through the store, across a store reset', async () => {
      const { backend, writeAction } = spyBackend();
      const live = recordingStore(backend);
      const { worker } = setup(live, () => Date.now());
      const dispatchNote = (n: DiagnosticNote) => {
        live.dispatch(recordDiagnostic(n));
      };
      const first = wiring!.startRecording(dispatchNote)!;
      worker.emit({ type: 'correction', correction: CORRECTION() });
      vi.advanceTimersByTime(60_000);
      first.finish();
      await live.flushPendingActionWrites();
      const kinds = () =>
        writeAction.mock.calls
          .map(([a]) => a as { type: string; payload: DiagnosticNote })
          .filter((a) => a.type === 'diagnostics/note')
          .map((a) => a.payload);
      const firstNotes = kinds();
      expect(ofKind(firstNotes, 'revisit-config')).toHaveLength(1);
      expect(ofKind(firstNotes, 'revisit-switch')).toHaveLength(1);
      // One at 60 s, one at Stop.
      expect(ofKind(firstNotes, 'revisit-stats')).toHaveLength(2);
      const config = ofKind(firstNotes, 'revisit-config')[0]!.detail;
      expect(config.started).toBe(true);
      expect(config.reason).toBeNull();
      expect(typeof JSON.parse(config.tuning as string)).toBe('object');
      const stats = ofKind(firstNotes, 'revisit-stats')[0]!.detail;
      expect(stats.corrections).toBe(1);

      live.dispatch(resetSlamAppState());
      live.dispatch(
        startSession({ scenarioName: 'T', sessionName: 's2', startTime: T0 })
      );
      writeAction.mockClear();
      const second = wiring!.startRecording(dispatchNote)!;
      second.finish();
      await live.flushPendingActionWrites();
      const secondNotes = kinds();
      expect(ofKind(secondNotes, 'revisit-config')).toHaveLength(1);
      expect(ofKind(secondNotes, 'revisit-switch')).toHaveLength(0);
      expect(ofKind(secondNotes, 'revisit-stats')).toHaveLength(1);
    });

    // Why: a phone where the worker cannot start must say so in the
    // recording, or a recording without switches reads as "no revisit".
    it('without a worker, the config note says why it is off', () => {
      const off = wireRevisitCorrection({
        arWorldGroup: new THREE.Group(),
        store: recordingStore(),
        enabled: true,
        licenseKey: 'k',
        createWorker: () => null,
      });
      const notes: DiagnosticNote[] = [];
      const rec = off.startRecording((n) => notes.push(n));
      rec?.finish();
      const config = ofKind(notes, 'revisit-config');
      expect(config).toHaveLength(1);
      expect(config[0]!.detail.started).toBe(false);
      expect(String(config[0]!.detail.reason)).toMatch(/did not start/);
      expect(ofKind(notes, 'revisit-stats')).toHaveLength(0);
    });

    // Why: off by default costs nothing, also in the recording.
    it('off: no notes', () => {
      const off = wireRevisitCorrection({
        arWorldGroup: new THREE.Group(),
        store: recordingStore(),
        enabled: false,
      });
      expect(off.startRecording(() => {})).toBeNull();
    });
  });
});
