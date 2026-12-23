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

import {
  describe,
  it,
  expect,
  vi,
  beforeAll,
  beforeEach,
  afterEach,
} from 'vitest';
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

// Stats.js needs a canvas; the stub keeps the overlay's line API.
vi.mock('gps-plus-slam-app-framework/visualization/perf-stats-overlay', () => ({
  createPerfStatsOverlay: vi.fn(() => ({
    dom: document.createElement('div'),
    panelCount: 3,
    update: vi.fn(),
    setLine: vi.fn(),
    dispose: vi.fn(),
  })),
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
import { selectRawOdometryPositions } from 'gps-plus-slam-app-framework/state/app-selectors';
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
import { createRevisitTilePlacement } from '../ar/revisit-tile-placement';
import { wireFrameTileStack } from '../visualization/frame-tile-stack';
import { wireRefPointSubscribers } from '../state/ref-point-subscribers';
import { refPointVisualizer } from '../visualization/ref-point-visualizer';
import { addRefPointEntry } from '../state/ref-points-slice';
import { relocalizationObserved } from 'gps-plus-slam-app-framework/state/ar-space-correction-slice';
import type { ReplayAction } from 'gps-plus-slam-app-framework/state/replay-engine';
import { createPerfStatsOverlay } from 'gps-plus-slam-app-framework/visualization/perf-stats-overlay';
import {
  STORAGE_KEY,
  loadRecordingOptions,
  saveRecordingOptions,
} from '../state/recording-options';
import { selectLoopClosuresIgnored } from '../state/replay-notes-slice';

const T0 = 1_750_000_000_000;
const ZERO = { lat: 47.5, lon: 8.7 };
const FAKE_ZIP = new Uint8Array([1, 2, 3]);

/**
 * Build a synthetic recording with GPS fixes, a relocalization, a frame tile,
 * a marked ref point, and a drift correction.
 */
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
    // A relocalization: a frame move. The marker before it is moved by the
    // AR-space correction; the revisit feed starts a new segment here.
    relocalizationObserved({
      t: T0 + 1_500,
      tLast: T0 + 1_467,
      lastPose: { position: [0, 1.5, 0], rotation: [0, 0, 0, 1] },
      tPrev: null,
      prevPose: null,
      newPose: { position: [0.6, 1.5, -0.4], rotation: [0, 0, 0, 1] },
    }),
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
      // A live mark: its pose, read before the name picker, is placed by
      // the alignment and the drift correction at its pose time.
      position: [2, 0, -1],
      rotation: [0, 0, 0, 1],
      capturedAt: T0 + 2_600,
      rawGpsPoint: {
        id: 'ref-a-gps',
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
        segment: 1,
        segmentStartT: T0 + 1_500,
        tSwitch: T0 + 10_000,
        jumpM: 1.8,
        edges: 3,
        keptEdges: 2,
        nodeTimes: [T0 + 1_500, T0 + 10_000],
        nodeMaps: [0, 0, 0, 0, 1.6, 0, -0.9, 5],
      },
    },
    gpsEvent('gps-4', 11_000, 0.0, 0.00015, [0, 0, 11]),
    endSession(),
  ];
}

/** Collect world and local positions of frame tiles, ref points, and cyan fused markers in a scene. */
function collectSceneSnapshot(scene: THREE.Scene) {
  scene.updateMatrixWorld(true);
  const tiles: THREE.Vector3[] = [];
  const tileLocals: THREE.Vector3[] = [];
  const refPoints: THREE.Vector3[] = [];
  const cyanMarkers: THREE.Vector3[] = [];
  const cyanLocals: THREE.Vector3[] = [];

  scene.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const world = new THREE.Vector3();
    obj.getWorldPosition(world);
    // A tile's pose is on the object its picture hangs below.
    if (obj.parent?.name.startsWith('frame-tile-frames/')) {
      tiles.push(world);
      tileLocals.push(obj.parent.position.clone());
    } else if (obj.name.startsWith('ref-point')) {
      refPoints.push(world);
    } else if (
      obj.material instanceof THREE.MeshBasicMaterial &&
      obj.material.color.getHex() === 0x00ffff
    ) {
      cyanMarkers.push(world);
      cyanLocals.push(obj.position.clone());
    }
  });

  return { tiles, tileLocals, refPoints, cyanMarkers, cyanLocals };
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
      migrationApplied: false,
    },
    getFinalState: vi.fn(),
  });
}

describe('replay revisit drift correction', () => {
  // The library's action creators work only once a store was built through
  // the framework (its licence check), so each test can run on its own.
  beforeAll(() => {
    createRecorderStore({ storageBackend: new NullStorageBackend() });
  });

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
  // store and registry logic, so the frame tile, the cyan fused markers and
  // the marked reference point land where the live session put them; the
  // run with the corrections ignored shows the correction moved each of them,
  // so a replay that skipped one would fail here.
  it('replays a relocalization and a drift correction: tiles, cyan markers and a marked ref point land where live put them', async () => {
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

    refPointVisualizer.setSceneSource(() => liveScene);

    const liveTilePlacement = createRevisitTilePlacement(
      liveRevisitRegistry,
      liveArCorrection.onPlaced
    );
    // As wire-ar-scene.ts does: the fused markers go into the AR-space
    // correction's group and are handed to the revisit correction with their
    // pose time, so a drift correction re-places them like the tiles.
    gpsEventVisualizer.setSceneSource({
      getScene: () => liveScene,
      getArWorldGroup: () => liveArCorrection.arContent ?? liveArWorldGroup,
      onFusedPlaced: liveTilePlacement.onPlaced,
    });
    const unwireLiveTiles = wireFrameTileStack({
      arWorldGroup: liveArWorldGroup,
      store: liveStore,
      blobSource: () => Promise.resolve(new Blob([new Uint8Array(2048)])),
      divisor: 2,
      maxTiles: 100,
      keep: 'newest',
      onPlaced: liveTilePlacement.onPlaced,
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
    const liveRawOdom = selectRawOdometryPositions(liveStore.getState());
    expect(liveSnapshot.refPoints).toHaveLength(1);
    expect(liveSnapshot.cyanMarkers).toHaveLength(liveRawOdom.length);
    // Confirm the relocalization moved gps-1 (captured before it, outside the
    // drift-correction segment) from its raw odometry position.
    expect(
      liveSnapshot.cyanLocals[0]!.distanceTo(
        new THREE.Vector3(...liveRawOdom[0]!)
      )
    ).toBeGreaterThan(0.1);
    // Confirm the drift correction moved at least one post-relocalization cyan
    // fused marker from its raw odometry position in local space.
    expect(
      Math.max(
        ...liveRawOdom
          .slice(1)
          .map((raw, i) =>
            liveSnapshot.cyanLocals[i + 1]!.distanceTo(
              new THREE.Vector3(...raw)
            )
          )
      )
    ).toBeGreaterThan(0.1);
    expect(liveAlignment).not.toBeNull();

    // Clean up live singletons before replay
    unsubLiveRefPoints();
    unsubLiveStore();
    unwireLiveTiles();
    liveTilePlacement.dispose();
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

    // add2dImage, revisitCorrectionReceived and endSession carry no timestamp
    // that extractActionTimestamp reads, so computeInterActionDelay returns 0
    // and the engine dispatches them in one task: in replay the tile registers
    // after the correction (live: before), and both agree because the registry
    // places a late object by the correction in force at its capture time. The
    // fixture's tile is captured after the relocalization, so it still
    // registers in its own frame; a tile captured before a freezing frame move
    // (a tracking restart; not this relocalization, which the AR-space hook
    // handles) whose decode ends after it is the known limit, not covered here;
    // filed in
    // GpsPlusSlamJs_AppFramework/docs/2026-12-08-0920-revisit-tile-decode-race-followup.md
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

    // Every cyan fused marker matches live in both local and world space.
    for (let i = 0; i < liveSnapshot.cyanMarkers.length; i++) {
      expect(
        replaySnapshot.cyanLocals[i]!.distanceTo(liveSnapshot.cyanLocals[i]!)
      ).toBeLessThan(1e-5);
      expect(
        replaySnapshot.cyanMarkers[i]!.distanceTo(liveSnapshot.cyanMarkers[i]!)
      ).toBeLessThan(1e-5);
    }

    controller.dispose();
    gpsEventVisualizer.clearAll();
    refPointVisualizer.clearAll();

    // --- 3. The same recording with the corrections ignored ---
    mockLoadedRecording(actions);
    const ignored = await startReplayMode(FAKE_ZIP, {
      container: document.createElement('div'),
      onProgress: vi.fn(),
      onComplete: vi.fn(),
      onError: vi.fn(),
      ignoreLoopClosures: true,
    });
    await ignored.play(10_000);
    await flushMicrotasks();
    const uncorrected = collectSceneSnapshot(replaySceneRef.current!.scene);
    ignored.dispose();

    // Each object the correction moved must still be there. A missing ref
    // point is the regression the replay's dispose fixes: a mesh kept across
    // replays is reused by the next replay's diff and stays in the disposed
    // scene, so a second replay of a recording showed no ref points.
    expect(uncorrected.tiles).toHaveLength(liveSnapshot.tiles.length);
    expect(uncorrected.cyanMarkers).toHaveLength(
      liveSnapshot.cyanMarkers.length
    );
    expect(uncorrected.refPoints).toHaveLength(liveSnapshot.refPoints.length);

    const moved = (a: THREE.Vector3[], b: THREE.Vector3[]): number =>
      Math.max(...a.map((p, i) => p.distanceTo(b[i]!)));
    expect(moved(liveSnapshot.tiles, uncorrected.tiles)).toBeGreaterThan(0.1);
    expect(
      moved(liveSnapshot.cyanMarkers, uncorrected.cyanMarkers)
    ).toBeGreaterThan(0.1);
    expect(
      moved(liveSnapshot.cyanLocals, uncorrected.cyanLocals)
    ).toBeGreaterThan(0.1);
    expect(
      moved(liveSnapshot.refPoints, uncorrected.refPoints)
    ).toBeGreaterThan(0.1);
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

  // Why this test matters: with the option ticked the replay re-places
  // nothing, which looks the same as a recording without corrections; the
  // note in the replay store and the stats overlay's revisit row must say
  // that the recorded corrections were dropped.
  it('notes the ignored corrections in the replay store and on the stats row', async () => {
    saveRecordingOptions({
      ...loadRecordingOptions(),
      visualization: {
        ...loadRecordingOptions().visualization,
        statsOverlay: true,
      },
    });
    try {
      mockLoadedRecording(buildRecordingActions());
      const ignored = await startReplayMode(FAKE_ZIP, {
        container: document.createElement('div'),
        onProgress: vi.fn(),
        onComplete: vi.fn(),
        onError: vi.fn(),
        ignoreLoopClosures: true,
      });
      expect(selectLoopClosuresIgnored(ignored.getStore().getState())).toBe(1);
      const overlay = vi.mocked(createPerfStatsOverlay).mock.results[0]!
        .value as ReturnType<typeof createPerfStatsOverlay>;
      expect(overlay.setLine).toHaveBeenLastCalledWith(
        'revisit: 1 recorded switch ignored'
      );
      ignored.dispose();
      expect(overlay.setLine).toHaveBeenLastCalledWith(null);
    } finally {
      localStorage.removeItem(STORAGE_KEY);
    }
  });
});
