/**
 * Replay session — the framework-level composer that lets ANY consumer app
 * replay a recorded session on the desktop (no phone, no WebXR) with live mesh
 * reconstruction, in a handful of lines.
 *
 * It wires together the pieces that already exist so a consumer does not have to
 * copy the RecorderApp's `replay/replay-mode.ts` orchestrator:
 *   - a store (a fresh framework store by default, or one the caller injects),
 *   - the non-WebXR desktop scene (`initReplayScene`),
 *   - the shared state→visuals bridge (`wireStoreSubscribers`: exact alignment +
 *     GPS event markers + the recorded camera trajectory driving `arpose`),
 *   - the occupancy grid → cube visualizer + occlusion mesh path, fed by the
 *     replayed `recordDepthSample` stream (`subscribeReplayOccupancy`),
 *   - a {@link ReplayEngine} driving the recorded action list.
 *
 * The consumer supplies an already-loaded `RecordedAction[]` (the loader stays a
 * consumer concern — the framework does not migrate old-era recordings). For a
 * current-era zip, `loadActionsFromZip` (storage/zip-reader) turns it into the
 * action list with zero recorder-side code.
 *
 * App-specific layers (the RecorderApp's frame tiles, ref point markers,
 * content correction and stats overlay) are NOT built here: an app adds them
 * on the session's scene through `wireLayers`. This composer ships only the
 * generally-useful defaults every replay consumer wants.
 *
 * @see replay-session.ts.md for the full API and examples.
 */

import * as THREE from 'three';
import type { ReducersMapObject } from '@reduxjs/toolkit';
import {
  createSlamAppStore,
  type SlamAppStore,
} from '../state/create-slam-app-store.js';
import { NullStorageBackend } from '../storage/null-storage-backend.js';
import {
  ReplayEngine,
  type ActionTimestampReader,
  type ReplayAction,
  type ReplayState,
} from '../state/replay-engine.js';
import {
  initReplayScene,
  disposeReplayScene,
  updateOrbitTarget,
  applyReplayAlignment,
} from '../ar/replay-scene.js';
import {
  wireStoreSubscribers,
  type StoreSubscriberDeps,
} from './store-subscribers.js';
import { gpsEventVisualizer } from '../visualization/gps-event-markers.js';
import { OccupancyGrid } from '../ar/occupancy-grid.js';
import { OccupancyCubesVisualizer } from '../visualization/occupancy-cubes-visualizer.js';
import { OcclusionMesh } from '../visualization/occlusion-mesh.js';
import { subscribeReplayOccupancy } from '../state/replay-occupancy-subscriber.js';
import {
  nueToWebXR,
  nueQuaternionToWebXR,
} from '../ar/nue-webxr-conversions.js';
import { createLogger } from '../utils/logger.js';
import { runAllThenThrow } from '../utils/run-all-then-throw.js';

const log = createLogger('ReplaySession');

/** Occupancy-reconstruction options for a replay session. */
export interface ReplayOccupancyConfig {
  /** Build the occupancy grid + visualizers at all. Default `true`. */
  readonly enabled?: boolean;
  /** Voxel edge length in metres. Default 0.15. */
  readonly cellSizeM?: number;
  /** Minimum observations before a cell is drawn (noise filter). Default 1. */
  readonly minObservations?: number;
  /** Show the instanced debug cubes. Default `true`. */
  readonly showCubes?: boolean;
  /**
   * Build the depth-only occlusion mesh (detailed style). Default `true`. Its
   * visible skin starts `off` (invisible depth-only); a consumer flips it via
   * {@link ReplaySessionController.getOcclusionMesh}`.setDebugStyle(...)`.
   */
  readonly showOcclusionMesh?: boolean;
  /** Minimum delay between two visualizer refreshes (ms). Default 250. */
  readonly refreshIntervalMs?: number;
}

export interface StartReplaySessionOptions {
  /** The already-loaded recorded action list to replay. */
  readonly actions: ReplayAction[];
  /** DOM element that receives the desktop replay canvas. */
  readonly container: HTMLElement;
  /**
   * Store to replay into. Defaults to a fresh framework store with no
   * persistence (`NullStorageBackend`). Inject one only to add app-specific
   * slices; it MUST carry the framework recording slice. Typed as the store
   * the engine dispatches into, so an app store whose state type has no
   * index signature (an app's own root state interface) fits too.
   */
  readonly store?: SlamAppStore<ReducersMapObject>;
  /** Occupancy reconstruction config (see {@link ReplayOccupancyConfig}). */
  readonly occupancy?: ReplayOccupancyConfig;
  /**
   * How each action's pacing time is read (see `ReplayEngineOptions`).
   * Default `extractActionTimestamp`, which knows the framework's actions
   * only; pass a reader when the recording carries timed app actions.
   */
  readonly timestampOf?: ActionTimestampReader;
  /**
   * Adds an app's own layers on the replay scene. Called once, right after
   * the scene is created and before the session's own store subscribers, so
   * the layers' subscribers run first on every dispatch. A throw here tears
   * the scene down again and is rethrown.
   */
  readonly wireLayers?: (scene: ReplaySceneHandles) => ReplaySessionLayers;
  /** Called after each action dispatch: (current, total). */
  readonly onProgress?: (current: number, total: number) => void;
  /** Called when all actions have been dispatched. */
  readonly onComplete?: () => void;
  /** Called when a dispatch throws: (actionIndex, error). */
  readonly onError?: (actionIndex: number, error: Error) => void;
}

/** What an app's {@link StartReplaySessionOptions.wireLayers} adds to a session. */
export interface ReplaySessionLayers {
  /**
   * Node the GPS event markers are parented under instead of
   * `arWorldGroup` (for example a group that corrects content after a
   * relocalization). `null` or absent keeps `arWorldGroup`.
   */
  readonly markerParent?: THREE.Group | null;
  /**
   * Called with each new fused GPS marker and its pose time, as the live
   * scene source's `onFusedPlaced` (for example to register it with a drift
   * correction that re-places it). Absent: no hook.
   */
  readonly onFusedPlaced?: (marker: THREE.Object3D, capturedAt: number) => void;
  /** Map overlay the store-to-visuals bridge feeds (see `StoreSubscriberDeps`). */
  readonly mapOverlay?: StoreSubscriberDeps['mapOverlay'];
  /**
   * Releases the layers. Called once from the session's `dispose`, after the
   * engine stops, the session's subscribers detach and the marker scene
   * source is restored, and before the scene is torn down.
   */
  dispose(): void;
}

/** Handles to the replay scene graph (for adding consumer content). */
export interface ReplaySceneHandles {
  readonly scene: THREE.Scene;
  readonly arWorldGroup: THREE.Group;
  readonly arpose: THREE.Object3D;
  readonly camera: THREE.PerspectiveCamera;
  readonly renderer: THREE.WebGLRenderer;
}

export interface ReplaySessionController {
  /** Start dispatching actions at the given speed factor (default 1). */
  play(speedFactor?: number): Promise<void>;
  /** Pause the replay. */
  pause(): void;
  /** Resume from where we paused. */
  resume(): Promise<void>;
  /** Change playback speed (takes effect on the next delay). */
  setSpeed(factor: number): void;
  /** Current engine state. */
  getState(): ReplayState;
  /** The replay store (same instance the subscribers observe). */
  getStore(): SlamAppStore;
  /** The replay scene graph handles. */
  getScene(): ReplaySceneHandles;
  /** The reconstructed occupancy grid, or `null` when occupancy is disabled. */
  getOccupancyGrid(): OccupancyGrid | null;
  /** The cube visualizer, or `null` when disabled/not built (for a live mesh-view toggle). */
  getCubesVisualizer(): OccupancyCubesVisualizer | null;
  /** The occlusion mesh, or `null` when disabled/not built. */
  getOcclusionMesh(): OcclusionMesh | null;
  /** Total number of loaded actions. */
  getActionCount(): number;
  /** Tear down engine, subscribers, visualizers and the scene. */
  dispose(): void;
}

/**
 * Compose and start a desktop replay session. Synchronous — the caller drives
 * playback via the returned controller.
 */
export function startReplaySession(
  options: StartReplaySessionOptions
): ReplaySessionController {
  const { actions, container } = options;

  const store: SlamAppStore<ReducersMapObject> =
    options.store ??
    createSlamAppStore({
      storageBackend: new NullStorageBackend(),
      // High-throughput replay: skip RTK's expensive dev-only checks.
      enableDevChecks: false,
    });

  const scene = initReplayScene(container);
  log.info('Replay scene initialized');

  const layers = wireConsumerLayers(options.wireLayers, scene);

  // A throw past this point would leave the module-wide scene, the marker
  // source and the app's layers behind, so the start releases them first.
  let core: SessionCore;
  try {
    core = wireSessionCore(store, scene, layers, options);
  } catch (err) {
    rethrowAfterRelease(err, releaseSteps(layers));
  }
  const { engine, unsubscribeStore, occupancy } = core;

  let disposed = false;

  return {
    play(speedFactor = 1): Promise<void> {
      if (disposed) return Promise.resolve();
      return engine.play(actions, store, speedFactor);
    },
    pause(): void {
      engine.pause();
    },
    resume(): Promise<void> {
      if (disposed) return Promise.resolve();
      return engine.resume();
    },
    setSpeed(factor: number): void {
      engine.setSpeed(factor);
    },
    getState(): ReplayState {
      return engine.getState();
    },
    getStore(): SlamAppStore {
      return store;
    },
    getScene(): ReplaySceneHandles {
      return scene;
    },
    getOccupancyGrid(): OccupancyGrid | null {
      return occupancy?.grid ?? null;
    },
    getCubesVisualizer(): OccupancyCubesVisualizer | null {
      return occupancy?.cubes ?? null;
    },
    getOcclusionMesh(): OcclusionMesh | null {
      return occupancy?.occlusionMesh ?? null;
    },
    getActionCount(): number {
      return actions.length;
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      // Every step runs even when an earlier one throws; the first error
      // propagates after the scene is torn down.
      runAllThenThrow([
        () => engine.dispose(),
        unsubscribeStore,
        () => occupancy?.dispose(),
        ...releaseSteps(layers),
      ]);
      log.info('Replay session disposed');
    },
  };
}

/** What the session wires on the scene after the app's layers. */
interface SessionCore {
  readonly engine: ReplayEngine;
  readonly unsubscribeStore: () => void;
  readonly occupancy: OccupancyReconstruction | null;
}

/**
 * Point the GPS markers at the replay scene, wire the shared bridge and the
 * occupancy reconstruction, and build the engine. On a throw it detaches
 * what it wired itself; the caller releases the marker source, the layers
 * and the scene.
 */
function wireSessionCore(
  store: SlamAppStore<ReducersMapObject>,
  scene: ReplaySceneHandles,
  layers: WiredLayers,
  options: StartReplaySessionOptions
): SessionCore {
  // Point the framework's GPS-event marker singleton at the replay scene (it is
  // scene-source-driven, like the RecorderApp's replay path); dispose() restores
  // the live default so a later AR session parents markers correctly again.
  gpsEventVisualizer.setSceneSource({
    getScene: () => scene.scene,
    getArWorldGroup: () => layers.markerParent,
    ...(layers.onFusedPlaced ? { onFusedPlaced: layers.onFusedPlaced } : {}),
  });

  // Shared state→visuals bridge. Each alignment lands exactly, in the frame it
  // arrives (no smoothing); the recorded odom
  // pose drives `arpose` so the orbit camera follows the recorded trajectory;
  // alignment snapshots recentre the orbit target.
  const snapshotPos = new THREE.Vector3();
  const unsubscribeStore = wireStoreSubscribers(store, {
    applyAlignmentMatrix: applyReplayAlignment,
    gpsEventVisualizer,
    mapOverlay: layers.mapOverlay,
    onNewOdomPose: (odomPosition, odomRotation) => {
      const webxrPos = nueToWebXR(odomPosition);
      scene.arpose.position.fromArray(webxrPos);
      const webxrRot = nueQuaternionToWebXR(odomRotation);
      scene.arpose.quaternion.fromArray(webxrRot);
    },
    onAlignmentSnapshot: (nuePosition) => {
      snapshotPos.fromArray(nuePosition);
      updateOrbitTarget(snapshotPos);
    },
  });

  let occupancy: OccupancyReconstruction | null = null;
  try {
    // Occupancy reconstruction (grid → cubes + occlusion mesh) is a
    // self-contained unit; see setupOccupancyReconstruction below.
    const occupancyConfig = options.occupancy ?? {};
    occupancy =
      (occupancyConfig.enabled ?? true)
        ? setupOccupancyReconstruction(
            store,
            scene.arWorldGroup,
            occupancyConfig
          )
        : null;
    return { engine: createEngine(options), unsubscribeStore, occupancy };
  } catch (err) {
    rethrowAfterRelease(err, [() => occupancy?.dispose(), unsubscribeStore]);
  }
}

/** The engine with the caller's pacing reader and callbacks. */
function createEngine(options: StartReplaySessionOptions): ReplayEngine {
  const engine = new ReplayEngine(
    options.timestampOf ? { timestampOf: options.timestampOf } : {}
  );
  if (options.onProgress) engine.onProgress(options.onProgress);
  if (options.onComplete) engine.onComplete(options.onComplete);
  if (options.onError) engine.onError(options.onError);
  return engine;
}

/**
 * Release what a failed start built, then rethrow the start's own error. A
 * failing release is logged, so the caller still learns why the start
 * failed.
 */
function rethrowAfterRelease(
  err: unknown,
  steps: ReadonlyArray<() => void>
): never {
  try {
    runAllThenThrow(steps);
  } catch (releaseErr) {
    log.warn('Replay session release after a failed start failed', releaseErr);
  }
  throw err;
}

/**
 * The last teardown steps: restore the live-session marker source BEFORE
 * tearing the scene down (so a later AR session gets the default marker
 * wiring back), release the app's layers, then the scene.
 */
function releaseSteps(layers: WiredLayers): Array<() => void> {
  return [
    () => gpsEventVisualizer.setSceneSource(null),
    () => layers.dispose(),
    disposeReplayScene,
  ];
}

/** An app's layers with their defaults filled in. */
interface WiredLayers {
  readonly markerParent: THREE.Group;
  readonly onFusedPlaced: ReplaySessionLayers['onFusedPlaced'];
  readonly mapOverlay: NonNullable<StoreSubscriberDeps['mapOverlay']> | null;
  dispose(): void;
}

/**
 * Run an app's layer wiring on the fresh scene and fill in the defaults
 * (markers under `arWorldGroup`, no map). The scene is a module-wide
 * singleton, so a throw tears it down before it propagates.
 */
function wireConsumerLayers(
  wireLayers: StartReplaySessionOptions['wireLayers'],
  scene: ReplaySceneHandles
): WiredLayers {
  if (!wireLayers) {
    return {
      markerParent: scene.arWorldGroup,
      onFusedPlaced: undefined,
      mapOverlay: null,
      dispose() {},
    };
  }
  let layers: ReplaySessionLayers;
  try {
    layers = wireLayers(scene);
  } catch (err) {
    rethrowAfterRelease(err, [disposeReplayScene]);
  }
  return {
    markerParent: layers.markerParent ?? scene.arWorldGroup,
    onFusedPlaced: layers.onFusedPlaced,
    mapOverlay: layers.mapOverlay ?? null,
    dispose: () => layers.dispose(),
  };
}

/** The occupancy grid + its visualizers + their combined teardown. */
interface OccupancyReconstruction {
  readonly grid: OccupancyGrid;
  readonly cubes: OccupancyCubesVisualizer | null;
  readonly occlusionMesh: OcclusionMesh | null;
  dispose(): void;
}

/**
 * Build the occupancy grid, the (optional) cube visualizer + occlusion mesh, and
 * the depth-sample subscription that refreshes them. Kept out of the main
 * composer so its branches don't inflate that function's complexity.
 */
function setupOccupancyReconstruction(
  store: SlamAppStore,
  arWorldGroup: THREE.Object3D,
  config: ReplayOccupancyConfig
): OccupancyReconstruction {
  const cellSizeM = config.cellSizeM ?? 0.15;
  const minObservations = config.minObservations ?? 1;
  const grid = new OccupancyGrid({ cellSizeM });
  // Built one by one so a throw part-way releases what is already built.
  let cubes: OccupancyCubesVisualizer | null = null;
  let occlusionMesh: OcclusionMesh | null = null;
  let unsubscribe: () => void;
  try {
    if (config.showCubes ?? true) {
      cubes = new OccupancyCubesVisualizer(arWorldGroup, { minObservations });
    }
    if (config.showOcclusionMesh ?? true) {
      occlusionMesh = new OcclusionMesh(arWorldGroup);
    }
    unsubscribe = subscribeOccupancyRefresh(store, grid, config, {
      cubes,
      occlusionMesh,
    });
  } catch (err) {
    rethrowAfterRelease(err, [
      () => cubes?.dispose(),
      () => occlusionMesh?.dispose(),
    ]);
  }

  return {
    grid,
    cubes,
    occlusionMesh,
    dispose(): void {
      runAllThenThrow([
        unsubscribe,
        () => cubes?.dispose(),
        () => occlusionMesh?.dispose(),
      ]);
    },
  };
}

/** Refresh the occupancy visualizers from the replayed depth samples. */
function subscribeOccupancyRefresh(
  store: SlamAppStore,
  grid: OccupancyGrid,
  config: ReplayOccupancyConfig,
  views: {
    readonly cubes: OccupancyCubesVisualizer | null;
    readonly occlusionMesh: OcclusionMesh | null;
  }
): () => void {
  const { cubes, occlusionMesh } = views;
  const cellSizeM = config.cellSizeM ?? 0.15;
  const minObservations = config.minObservations ?? 1;
  return subscribeReplayOccupancy({
    store,
    grid,
    refreshIntervalMs: config.refreshIntervalMs,
    onRefresh: (viewerPose) => {
      cubes?.refresh(grid, viewerPose);
      occlusionMesh?.update(
        grid.getOccupiedCells(minObservations),
        cellSizeM,
        (cell) => grid.getCellPoint(cell)
      );
    },
    onError: (err) => log.warn('Occupancy refresh failed during replay', err),
  });
}
