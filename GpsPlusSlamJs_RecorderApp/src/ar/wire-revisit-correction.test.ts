/**
 * The RecorderApp revisit correction, through the real recorder store, the
 * real framework feed and registry and a fake worker that plays back what
 * the library's worker would post. The exact re-placement is the
 * registry's own test; here the wiring is pinned: off means nothing runs,
 * captures and depth reach the worker, a correction is recorded with the
 * session and moves the tiles placed before it, a store swap and the
 * session end are followed.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import type { RevisitCorrectionFeedOptions } from 'gps-plus-slam-app-framework/ar/revisit-correction-feed';
import { startSession } from 'gps-plus-slam-app-framework/state/recording-slice';
import { setZeroPos } from 'gps-plus-slam-app-framework/state';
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
import { createStoreRef, type StoreRef } from '../state/store-ref';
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

const depth = (t: number, withProjection = true): DepthSample => ({
  timestamp: t,
  cameraPos: [0, 1.5, 0],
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
  const storeRef: StoreRef<RecorderStore> = createStoreRef(store);
  wiring = wireRevisitCorrection({
    arWorldGroup,
    storeRef,
    enabled: true,
    licenseKey: 'test-key',
    createWorker: () => worker,
  });
  worker.emit({ type: 'ready' });
  return { worker, arWorldGroup, storeRef, wiring };
}

const frames = (w: ReturnType<typeof fakeWorker>) =>
  w.posted.filter((m) => m.type === 'frame') as unknown as {
    frame: { depth: unknown; t: number };
  }[];

describe('wireRevisitCorrection', () => {
  // Why: the feature is off by default and experimental; off must cost
  // nothing (no worker, no frame hook) and must not route any tile.
  it('off: no worker is made and nothing is routed', () => {
    const createWorker = vi.fn(() => fakeWorker());
    const off = wireRevisitCorrection({
      arWorldGroup: new THREE.Group(),
      storeRef: createStoreRef(recordingStore()),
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
      storeRef: createStoreRef(recordingStore()),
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
  it('passes the latest depth sample only within the pairing window and with a projection', () => {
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

  // Why: a new recording swaps the store; the corrections must go into the
  // new one and the worker must start a new segment.
  // The swap's reset is stamped on the capture clock, pinned here to T0 so
  // the correction's nodes (after T0) are not taken for pre-reset ones.
  it('follows a store swap', () => {
    const { worker, storeRef } = setup();
    vi.spyOn(performance, 'now').mockReturnValue(T0 - performance.timeOrigin);
    try {
      const next = recordingStore();
      storeRef.set(next);
      expect(
        worker.posted.filter((m) => m.type === 'reset').map((m) => m.reason)
      ).toContain('new recording');
      worker.emit({
        type: 'correction',
        correction: wire([
          [T0 + 1_000, 0, 0, 0, 0],
          [T0 + 2_000, 0.1, 0, 0, 1],
        ]),
      });
      expect(selectRevisitCorrection(next.getState())).not.toBeNull();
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
