/**
 * Replay drift correction and "Ignore loop closures" integration tests.
 *
 * Drives the real Recorder store, the real framework replay session, the real
 * revisit correction registry, the real AR-space correction, and the real
 * Three.js visualizers (frame tiles, reference points, fused cyan GPS markers).
 * Only WebGL/canvas/zip IO is stubbed so tests run deterministically in jsdom.
 *
 * @vitest-environment jsdom
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as THREE from 'three';

const { replaySceneRef } = vi.hoisted(() => ({
  replaySceneRef: {
    current: null as {
      scene: THREE.Scene;
      arWorldGroup: THREE.Group;
      arpose: THREE.Object3D;
      camera: THREE.PerspectiveCamera;
      renderer: THREE.WebGLRenderer;
    } | null,
  },
}));

vi.mock('gps-plus-slam-app-framework/ar/replay-scene', () => ({
  initReplayScene: vi.fn(() => {
    const scene = new THREE.Scene();
    const arWorldGroup = new THREE.Group();
    arWorldGroup.name = 'ar-world';
    scene.add(arWorldGroup);
    const arpose = new THREE.Object3D();
    arWorldGroup.add(arpose);
    const handles = {
      scene,
      arWorldGroup,
      arpose,
      camera: new THREE.PerspectiveCamera(),
      renderer: {} as THREE.WebGLRenderer,
    };
    replaySceneRef.current = handles;
    return handles;
  }),
  disposeReplayScene: vi.fn(() => {
    replaySceneRef.current = null;
  }),
  applyReplayAlignment: vi.fn((matrix: readonly number[]) => {
    const group = replaySceneRef.current?.arWorldGroup;
    if (!group) return;
    group.matrix.fromArray(matrix);
    group.matrixAutoUpdate = false;
    group.updateMatrixWorld(true);
  }),
  updateOrbitTarget: vi.fn(),
}));

vi.mock(
  'gps-plus-slam-app-framework/visualization/frame-texture-decoder',
  () => ({
    decodeFrameTexture: vi.fn(() => Promise.resolve(new THREE.Texture())),
  })
);

vi.mock('../storage/zip-frame-blob-source', () => ({
  createZipFrameBlobSource: vi
    .fn()
    .mockResolvedValue(() => Promise.resolve(new Blob([new Uint8Array(2048)]))),
}));

vi.mock('../storage/recording-loader', () => ({
  loadRecording: vi.fn(),
}));

vi.mock('../visualization/occupancy-stack', () => ({
  wireOccupancyStack: vi.fn(() => ({
    grid: {},
    dispose: vi.fn(),
  })),
}));

import { startReplayMode } from './replay-mode.js';
import { loadRecording } from '../storage/recording-loader.js';
import { createRecorderStore } from '../state/recorder-store';
import { NullStorageBackend } from 'gps-plus-slam-app-framework/storage/null-storage-backend';
import {
  add2dImage,
  recordGpsEvent,
  selectAlignmentMatrix,
  setZeroPos,
} from 'gps-plus-slam-app-framework/state';
import {
  startSession,
  endSession,
} from 'gps-plus-slam-app-framework/state/recording-slice';
import {
  createRevisitCorrectionRegistry,
  selectRevisitCorrection,
} from 'gps-plus-slam-app-framework/ar/revisit-correction-registry';
import { wireStoreSubscribers } from 'gps-plus-slam-app-framework/composition/store-subscribers';
import { gpsEventVisualizer } from 'gps-plus-slam-app-framework/visualization/gps-event-markers';
import { wireArSpaceCorrection } from '../ar/wire-ar-space-correction';
import { wireFrameTileStack } from '../visualization/frame-tile-stack';
import { wireRefPointSubscribers } from '../state/ref-point-subscribers';
import { refPointVisualizer } from '../visualization/ref-point-visualizer';
import { addRefPointEntry } from '../state/ref-points-slice';
import type { ReplayAction } from 'gps-plus-slam-app-framework/state/replay-engine';

const T0 = 1_750_000_000_000;
const ZERO = { lat: 47.5, lon: 8.7 };
const FAKE_ZIP = new Uint8Array([1, 2, 3]);

/** Build a synthetic recording with GPS fixes, a frame tile, a ref point, and a drift correction. */
function buildRecordingActions(): ReplayAction[] {
  const gpsEvent = (
    id: string,
    tOffsetMs: number,
    latDelta: number,
    lonDelta: number,
    odomPos: [number, number, number]
  ): ReplayAction =>
    recordGpsEvent({
      odomPosition: odomPos,
      odomRotation: [0, 0, 0, 1],
      odomCapturedAt: T0 + tOffsetMs,
      rawGpsPoint: {
        id,
        latitude: ZERO.lat + latDelta,
        longitude: ZERO.lon + lonDelta,
        altitude: 0,
        latLongAccuracy: 3,
        timestamp: T0 + tOffsetMs,
      },
    });

  return [
    startSession({
      scenarioName: 'TestScenario',
      sessionName: 'revisit-replay-test',
      startTime: T0,
    }),
    setZeroPos(ZERO),
    // Enable alignment on the revisit-corrected odometry (as recorded live).
    {
      type: 'gpsData/setRevisitAlignmentEnabled',
      payload: true,
    },
    gpsEvent('gps-1', 1_000, 0.0, 0.0, [0, 0, 0]),
    gpsEvent('gps-2', 2_000, 0.0001, 0.0, [11, 0, 0]),
    gpsEvent('gps-3', 3_000, 0.0001, 0.00015, [11, 0, 11]),
    add2dImage({
      imageFile: 'frames/frame_0001.jpg',
      position: [1, 0, -2],
      rotation: [0, 0, 0, 1],
      screenRotation: 0,
      capturedAt: T0 + 2_500,
    }),
    addRefPointEntry({
      id: 'ref-a',
      name: 'Ref A',
      timestamp: T0 + 3_500,
      rawGpsPoint: {
        latitude: ZERO.lat + 0.00005,
        longitude: ZERO.lon + 0.00005,
        altitude: 0,
        latLongAccuracy: 2,
        timestamp: T0 + 3_500,
      },
    }),
    // Drift correction shifting the trajectory around T0 + 2_500 by a clear offset.
    {
      type: 'gpsData/revisitCorrectionReceived',
      payload: {
        source: 'live',
        generation: 1,
        segment: 0,
        segmentStartT: T0 + 500,
        tSwitch: T0 + 10_000,
        jumpM: 1.8,
        edges: 3,
        keptEdges: 2,
        nodeTimes: [T0 + 500, T0 + 10_000],
        nodeMaps: [0, 0, 0, 0, 1.6, 0, -0.9, 5],
      },
    },
    gpsEvent('gps-4', 11_000, 0.0, 0.00015, [0, 0, 11]),
    endSession(),
  ];
}

/** Collect world positions of frame tiles, ref points, and cyan fused markers in a scene. */
function collectSceneSnapshot(scene: THREE.Scene) {
  scene.updateMatrixWorld(true);
  const tiles: THREE.Vector3[] = [];
  const tileLocals: THREE.Vector3[] = [];
  const refPoints: THREE.Vector3[] = [];
  const cyanMarkers: THREE.Vector3[] = [];

  scene.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const world = new THREE.Vector3();
    obj.getWorldPosition(world);
    if (obj.name.startsWith('frame-tile-')) {
      tiles.push(world);
      tileLocals.push(obj.position.clone());
    } else if (obj.name.startsWith('ref-point')) {
      refPoints.push(world);
    } else if (
      obj.material instanceof THREE.MeshBasicMaterial &&
      obj.material.color.getHex() === 0x00ffff
    ) {
      cyanMarkers.push(world);
    }
  });

  return { tiles, tileLocals, refPoints, cyanMarkers };
}

async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 6; i++) {
    await Promise.resolve();
  }
}

function mockLoadedRecording(actions: ReplayAction[]): void {
  vi.mocked(loadRecording).mockResolvedValue({
    meta: null,
    actions: actions.map((action, i) => ({
      index: i + 1,
      filename: `actions/${String(i + 1).padStart(6, '0')}.json`,
      action,
    })),
    refPoints: [],
    capabilities: {
      hasSidecarRefPoints: false,
      hasFusedObservations: false,
      hasSessionMeta: false,
      hasFrames: true,
      hasDepth: false,
      odomCoordVersion: 5,
    },
    finalState: () => ({}) as never,
  });
}

describe('replay revisit drift correction', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    gpsEventVisualizer.clearAll();
    gpsEventVisualizer.setSceneSource(null);
    refPointVisualizer.clearAll();
    refPointVisualizer.setSceneSource(null);
  });

  afterEach(() => {
    gpsEventVisualizer.clearAll();
    gpsEventVisualizer.setSceneSource(null);
    refPointVisualizer.clearAll();
    refPointVisualizer.setSceneSource(null);
  });

  // Why this test matters: replay must reach the live result through the same
  // store and registry logic so tiles, reference points and cyan markers land
  // at the exact same world coordinates as a live session.
  it('Replaying a recording with corrections re-places tiles, reference points and cyan markers exactly as live', async () => {
    // --- 1. Live reference run ---
    const liveScene = new THREE.Scene();
    const liveArWorldGroup = new THREE.Group();
    liveArWorldGroup.name = 'ar-world';
    liveScene.add(liveArWorldGroup);

    const liveStore = createRecorderStore({
      storageBackend: new NullStorageBackend(),
      enableCompassColdStartOverride: false,
      enableCompassRotationPrior: false,
      enableCompassWebXRConsistency: false,
    });
    const actions = buildRecordingActions();
    const liveArCorrection = wireArSpaceCorrection({
      arWorldGroup: liveArWorldGroup,
      store: liveStore,
      enabled: true,
    });
    const liveRevisitRegistry = createRevisitCorrectionRegistry({
      group: liveArWorldGroup,
      ...(liveArCorrection.onPlaced
        ? { onPlaced: liveArCorrection.onPlaced }
        : {}),
    });
    liveRevisitRegistry.attach(liveStore);

    gpsEventVisualizer.setSceneSource({
      getScene: () => liveScene,
      getArWorldGroup: () => liveArCorrection.arContent ?? liveArWorldGroup,
    });
    refPointVisualizer.setSceneSource(() => liveScene);

    const unwireLiveTiles = wireFrameTileStack({
      arWorldGroup: liveArWorldGroup,
      store: liveStore,
      blobSource: () => Promise.resolve(new Blob([new Uint8Array(2048)])),
      divisor: 2,
      onPlaced: (object, capturedAt) => {
        if (capturedAt === undefined) {
          liveArCorrection.onPlaced?.(object, capturedAt);
          return;
        }
        liveRevisitRegistry.register(object, capturedAt);
      },
    });
    const unsubLiveStore = wireStoreSubscribers(liveStore, {
      applyAlignmentMatrix: (matrix) => {
        liveArWorldGroup.matrix.fromArray(matrix);
        liveArWorldGroup.matrixAutoUpdate = false;
        liveArWorldGroup.updateMatrixWorld(true);
      },
      gpsEventVisualizer,
    });
    const unsubLiveRefPoints = wireRefPointSubscribers(
      liveStore,
      refPointVisualizer
    );

    for (const action of actions) {
      liveStore.dispatch(action as never);
      await flushMicrotasks();
    }

    const liveSnapshot = collectSceneSnapshot(liveScene);
    const liveAlignment = selectAlignmentMatrix(liveStore.getState());
    expect(selectRevisitCorrection(liveStore.getState())).not.toBeNull();
    expect(liveSnapshot.tiles).toHaveLength(1);
    // Confirm the correction actually moved the tile from its raw pose [1, 0, -2].
    expect(
      liveSnapshot.tileLocals[0]!.distanceTo(new THREE.Vector3(1, 0, -2))
    ).toBeGreaterThan(0.1);
    expect(liveSnapshot.refPoints).toHaveLength(1);
    expect(liveSnapshot.cyanMarkers.length).toBeGreaterThan(0);
    expect(liveAlignment).not.toBeNull();

    // Clean up live singletons before replay
    unsubLiveRefPoints();
    unsubLiveStore();
    unwireLiveTiles();
    liveRevisitRegistry.dispose();
    liveArCorrection.dispose();
    gpsEventVisualizer.clearAll();
    gpsEventVisualizer.setSceneSource(null);
    refPointVisualizer.clearAll();
    refPointVisualizer.setSceneSource(null);

    // --- 2. Replay run ---
    mockLoadedRecording(actions);
    const controller = await startReplayMode(FAKE_ZIP, {
      container: document.createElement('div'),
      onProgress: vi.fn(),
      onComplete: vi.fn(),
      onError: vi.fn(),
    });

    await controller.play(10_000);
    await flushMicrotasks();

    const replayScene = replaySceneRef.current!.scene;
    const replaySnapshot = collectSceneSnapshot(replayScene);
    const replayAlignment = selectAlignmentMatrix(
      controller.getStore().getState()
    );

    expect(replayAlignment).toEqual(liveAlignment);
    expect(replaySnapshot.tiles).toHaveLength(liveSnapshot.tiles.length);
    expect(replaySnapshot.refPoints).toHaveLength(
      liveSnapshot.refPoints.length
    );
    expect(replaySnapshot.cyanMarkers).toHaveLength(
      liveSnapshot.cyanMarkers.length
    );

    // Frame tile local & world position match live (re-placed by the revisit registry).
    expect(
      replaySnapshot.tileLocals[0]!.distanceTo(liveSnapshot.tileLocals[0]!)
    ).toBeLessThan(1e-5);
    expect(
      replaySnapshot.tiles[0]!.distanceTo(liveSnapshot.tiles[0]!)
    ).toBeLessThan(1e-5);

    // Reference point matches live.
    expect(
      replaySnapshot.refPoints[0]!.distanceTo(liveSnapshot.refPoints[0]!)
    ).toBeLessThan(1e-5);

    // Every cyan fused marker matches live.
    for (let i = 0; i < liveSnapshot.cyanMarkers.length; i++) {
      expect(
        replaySnapshot.cyanMarkers[i]!.distanceTo(liveSnapshot.cyanMarkers[i]!)
      ).toBeLessThan(1e-5);
    }

    controller.dispose();
  });

  // Why this test matters: the "Ignore loop closures" option must drop
  // gpsData/revisitCorrectionReceived at replay start so neither the registry
  // nor the alignment sees any loop closure, matching an uncorrected replay.
  it('With the option on, nothing is re-placed and the alignment equals the uncorrected replay', async () => {
    const actionsWithCorrection = buildRecordingActions();
    const actionsWithoutCorrection = actionsWithCorrection.filter(
      (a) => a.type !== 'gpsData/revisitCorrectionReceived'
    );

    // --- 1. Uncorrected replay (recording without revisitCorrectionReceived) ---
    mockLoadedRecording(actionsWithoutCorrection);
    const uncorrected = await startReplayMode(FAKE_ZIP, {
      container: document.createElement('div'),
      onProgress: vi.fn(),
      onComplete: vi.fn(),
      onError: vi.fn(),
    });
    await uncorrected.play(10_000);
    await flushMicrotasks();

    const uncorrectedSnapshot = collectSceneSnapshot(
      replaySceneRef.current!.scene
    );
    const uncorrectedAlignment = selectAlignmentMatrix(
      uncorrected.getStore().getState()
    );
    uncorrected.dispose();
    gpsEventVisualizer.clearAll();
    refPointVisualizer.clearAll();

    // --- 2. Replay with ignoreLoopClosures: true ---
    mockLoadedRecording(actionsWithCorrection);
    const ignored = await startReplayMode(FAKE_ZIP, {
      container: document.createElement('div'),
      onProgress: vi.fn(),
      onComplete: vi.fn(),
      onError: vi.fn(),
      ignoreLoopClosures: true,
    });
    await ignored.play(10_000);
    await flushMicrotasks();

    const ignoredSnapshot = collectSceneSnapshot(replaySceneRef.current!.scene);
    const ignoredAlignment = selectAlignmentMatrix(
      ignored.getStore().getState()
    );

    expect(selectRevisitCorrection(ignored.getStore().getState())).toBeNull();
    expect(ignoredAlignment).toEqual(uncorrectedAlignment);
    expect(ignoredSnapshot.tiles).toHaveLength(1);
    expect(
      ignoredSnapshot.tileLocals[0]!.distanceTo(
        uncorrectedSnapshot.tileLocals[0]!
      )
    ).toBeLessThan(1e-5);
    expect(
      ignoredSnapshot.tiles[0]!.distanceTo(uncorrectedSnapshot.tiles[0]!)
    ).toBeLessThan(1e-5);

    ignored.dispose();
  });
});
