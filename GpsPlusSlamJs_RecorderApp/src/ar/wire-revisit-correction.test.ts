/**
 * The RecorderApp revisit correction, through the real recorder store, the
 * real framework feed and registry and a fake worker that plays back what
 * the library's worker would post. The exact re-placement is the
 * registry's own test; here the wiring is pinned: off means nothing runs,
 * captures and depth reach the worker, a correction is recorded with the
 * session and moves the tiles placed before it, a new recording and the
 * session end are followed.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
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
import type { StorageBackend } from 'gps-plus-slam-app-framework/storage/storage-backend';
import {
  createRecorderStore,
  type RecorderStore,
} from '../state/recorder-store';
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

/** One XR frame at capture-clock time `t` (ms), camera at x. */
function tick(t: number, x = 0) {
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
    dt: 0.033,
    elapsed: (t - performance.timeOrigin) / 1000,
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
});

function setup(store: RecorderStore = recordingStore()) {
  const worker = fakeWorker();
  const arWorldGroup = new THREE.Group();
  wiring = wireRevisitCorrection({
    arWorldGroup,
    store,
    enabled: true,
    licenseKey: 'test-key',
    createWorker: () => worker,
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
    expect(off.logText()).toBe('');
  });

  // Why: without a worker the feature is off, never run on the main
  // thread; the copied log must still say why.
  it('no worker: off, and the log says so', () => {
    const off = wireRevisitCorrection({
      arWorldGroup: new THREE.Group(),
      store: recordingStore(),
      enabled: true,
      licenseKey: 'k',
      createWorker: () => null,
    });
    expect(off.onPlaced).toBeUndefined();
    expect(off.logText()).toMatch(/off: the correction worker did not start/);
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

  // Why: the session end stops the worker and the tiles; the log stays
  // readable for the copy button after the session.
  it('dispose terminates the worker and keeps the log', () => {
    const { worker, arWorldGroup, wiring: w } = setup();
    const tile = new THREE.Object3D();
    arWorldGroup.add(tile);
    w.onPlaced!(tile, T0 + 1_000);
    w.dispose();
    expect(worker.terminated).toBe(true);
    expect(w.logText()).toMatch(/session end/);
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
});
