/**
 * Replay Mode Orchestrator
 *
 * Runs a recording on the framework's replay session
 * (`startReplaySession`): the session owns the scene, the shared
 * store-to-visuals bridge and the engine; this module creates the Recorder
 * store, adds the Recorder's own layers through the session's `wireLayers`
 * hook and returns a controller for UI integration.
 *
 * Key risks addressed:
 * - R6: Store identity: the session hands the same store to its
 *   subscribers and its engine so dispatched actions trigger visualization
 *   updates.
 * - R7: Error handling: onError is wired from config to the engine.
 * - R8: Data flow: zip bytes → loadRecording → actions → engine.
 */

import {
  createRecorderStore,
  type RecorderStore,
} from '../state/recorder-store';
import { NullStorageBackend } from 'gps-plus-slam-app-framework/storage/null-storage-backend';
import type {
  ReplayAction,
  ReplayState,
} from 'gps-plus-slam-app-framework/state/replay-engine';
import {
  startReplaySession,
  type ReplaySceneHandles,
  type ReplaySessionController,
  type ReplaySessionLayers,
} from 'gps-plus-slam-app-framework/composition/replay-session';
import type { MapData } from 'gps-plus-slam-app-framework/visualization/map-data';
import { wireRefPointSubscribers } from '../state/ref-point-subscribers';
import { wireRefPointMapMarkers } from '../ui/ref-point-map-markers';
import type { Map as LeafletMap } from 'leaflet';
import { refPointVisualizer } from '../visualization/ref-point-visualizer';
import { createLogger } from 'gps-plus-slam-app-framework/utils/logger';
import { runAllThenThrow } from 'gps-plus-slam-app-framework/utils/run-all-then-throw';
import { loadRecording } from '../storage/recording-loader.js';
import { recorderActionTimestamp } from './recorder-action-timestamp';
import { loadRecordingOptions } from '../state/recording-options';
import { createZipFrameBlobSource } from '../storage/zip-frame-blob-source';
import { wireFrameTileStack } from '../visualization/frame-tile-stack';
import { wireMeasurementDisplay } from '../visualization/wire-measurement-display';
import { wireArSpaceCorrection } from '../ar/wire-ar-space-correction';
import { createRevisitTilePlacement } from '../ar/revisit-tile-placement';
import { wireRevisitStatsRow } from '../ar/revisit-stats-row';
import { loopClosuresIgnored } from '../state/replay-notes-slice';
import { createRevisitCorrectionRegistry } from 'gps-plus-slam-app-framework/ar/revisit-correction-registry';
import {
  wireOccupancyStack,
  type OccupancyStackHandle,
} from '../visualization/occupancy-stack';
import {
  createPerfStatsOverlay,
  type PerfStatsOverlayHandle,
} from 'gps-plus-slam-app-framework/visualization/perf-stats-overlay';

const log = createLogger('ReplayMode');

/** Action type dropped at replay start when "Ignore loop closures" is on. */
const REVISIT_CORRECTION_ACTION_TYPE = 'gpsData/revisitCorrectionReceived';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface ReplayModeConfig {
  /** DOM container for the Three.js canvas */
  container: HTMLElement;
  /** Called after each action dispatch: (current, total) */
  onProgress: (current: number, total: number) => void;
  /** Called when all actions have been dispatched */
  onComplete: () => void;
  /** Called when a dispatch error occurs: (message) */
  onError: (actionIndex: number, error: Error) => void;
  /** Drop recorded `gpsData/revisitCorrectionReceived` actions at replay start. Default false. */
  ignoreLoopClosures?: boolean;
}

/**
 * Subset of the recorder's `LeafletMapOverlay` API that replay mode forwards
 * GPS updates to. Declared structurally (instead of importing the concrete
 * type) so replay mode stays decoupled from the live recorder map.
 * `getLeafletMap` hands the underlying Leaflet map to the store-driven
 * ref-point marker wirer.
 */
interface ReplayMapOverlay {
  setGpsPosition: (lat: number, lon: number) => void;
  render?: (data: MapData) => void;
  getLeafletMap?: () => LeafletMap | null;
}

export interface ReplayModeController {
  /** Start dispatching actions at the given speed factor */
  play(speedFactor: number): Promise<void>;
  /** Pause the replay */
  pause(): void;
  /** Resume from where we paused */
  resume(): Promise<void>;
  /** Change playback speed (takes effect on next delay) */
  setSpeed(factor: number): void;
  /** Get the current engine state */
  getState(): ReplayState;
  /** Get the replay store (R6: same instance used by subscribers) */
  getStore(): RecorderStore;
  /** Get the total number of loaded actions */
  getActionCount(): number;
  /** Set or clear the map overlay for GPS position updates via store subscribers */
  setMapOverlay(overlay: ReplayMapOverlay | null): void;
  /** Dispose all resources (scene, engine, subscribers) */
  dispose(): void;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Initialize replay mode: load actions from zip, create store + scene +
 * subscribers + engine, and return a controller.
 *
 * @param zipData - Raw zip file bytes
 * @param config - UI callbacks and container element
 * @returns Controller for driving replay from the UI
 */
export async function startReplayMode(
  zipData: Uint8Array,
  config: ReplayModeConfig
): Promise<ReplayModeController> {
  log.info('Starting replay mode...');

  // R8: Load + migrate the recording through the canonical version-transparent
  // loader. `loadRecording` parses session metadata, migrates actions to the
  // current schema, and exposes a memoised final state — replay only needs
  // the migrated action list, which it forwards to the ReplayEngine.
  const recording = await loadRecording(zipData);
  const allActions: ReplayAction[] = recording.actions.map((e) => e.action);
  const actions: ReplayAction[] = config.ignoreLoopClosures
    ? allActions.filter((a) => a.type !== REVISIT_CORRECTION_ACTION_TYPE)
    : allActions;
  const ignoredCount = allActions.length - actions.length;
  log.info(
    config.ignoreLoopClosures
      ? `Loaded ${actions.length} actions from zip (ignored ${ignoredCount} loop-closure corrections)`
      : `Loaded ${actions.length} actions from zip`
  );

  // Create store with NullStorageBackend (no persistence side effects).
  //
  // Compass opt-ins are DISABLED for replay: the framework would otherwise
  // re-derive them from its defaults (cold-start override defaults ON) and
  // auto-dispatch `setColdStartOverrideEnabled(true)` on the first replayed
  // `setZeroPos`, enabling an override a compass-calibration capture was
  // recorded WITHOUT. Replay's source of truth is the recorded action stream
  // alone: a
  // session recorded WITH the override on carries the
  // `setColdStartOverrideEnabled(true)` action, which replay re-applies AFTER the
  // `false` below (the framework's opt-in fires on the first `setZeroPos`, the
  // recorded action comes later in the stream), so both cases replay faithfully.
  //
  // The `false` is load-bearing and must stay explicit. Since gps-plus-slam-js
  // 1.16.0 the LIBRARY default is `true`, so "pass nothing" no longer means off —
  // and until 2026-07-26 the framework only dispatched on `true`, which made this
  // `false` a silent no-op that replayed old captures WITH an override they never
  // had. The framework now dispatches the value explicitly; see the invariant in
  // `create-slam-app-store.ts.md`.
  const store = createRecorderStore({
    storageBackend: new NullStorageBackend(),
    enableCompassColdStartOverride: false,
    enableCompassRotationPrior: false,
    enableCompassWebXRConsistency: false,
  });

  // The note that the corrections were dropped, so the stats row can say
  // why the replay re-places nothing.
  if (config.ignoreLoopClosures)
    store.dispatch(loopClosuresIgnored(ignoredCount));

  // Frame tile bytes come from the zip's frames/ entries. Read before the
  // session starts, because the session wires the layers synchronously. A
  // zip without frames must not stop replay, so a failure here only drops
  // the frame tiles.
  let frameBlobSource: Awaited<
    ReturnType<typeof createZipFrameBlobSource>
  > | null = null;
  try {
    frameBlobSource = await createZipFrameBlobSource(zipData);
  } catch (err) {
    log.warn(
      'Frame bytes could not be read from the zip; replay continues without frame tiles',
      err
    );
  }

  // Map overlay proxy — delegates to a late-bound real overlay so the
  // store subscriber can update the map even though it is created later.
  let mapOverlayTarget: ReplayMapOverlay | null = null;
  const mapOverlayProxy = {
    setGpsPosition(lat: number, lon: number): void {
      mapOverlayTarget?.setGpsPosition(lat, lon);
    },
    render(data: MapData): void {
      mapOverlayTarget?.render?.(data);
    },
  };

  // The framework's replay session builds the desktop scene, the shared
  // store-to-visuals bridge (exact alignment, GPS event markers, the
  // recorded trajectory driving arpose, orbit target on alignment
  // snapshots) and the engine (R6: one store for subscribers and engine).
  // The Recorder adds its own layers on that scene through wireLayers, and
  // keeps its own occupancy stack, so the framework's is off. The engine is
  // paced by the Recorder's reader: it reads the ref point entries' mark
  // times, which the framework does not know.
  const session = startReplaySession({
    actions,
    container: config.container,
    store,
    occupancy: { enabled: false },
    timestampOf: recorderActionTimestamp,
    wireLayers: (scene) =>
      wireRecorderLayers(scene, {
        store,
        container: config.container,
        frameBlobSource,
        mapOverlay: mapOverlayProxy,
      }),
    onProgress: config.onProgress,
    onComplete: config.onComplete,
    onError: config.onError,
  });

  // Subscribed after the session's bridge, so the ref point listeners run
  // after it on each dispatch.
  const { unsubscribeRefPoints, refPointMapMarkers } = wireRefPointLayers(
    store,
    session,
    () => mapOverlayTarget?.getLeafletMap?.() ?? null
  );

  let disposed = false;

  const controller: ReplayModeController = {
    play(speedFactor: number): Promise<void> {
      if (disposed) {
        return Promise.resolve();
      }
      return session.play(speedFactor);
    },

    pause(): void {
      session.pause();
    },

    resume(): Promise<void> {
      return session.resume();
    },

    setSpeed(factor: number): void {
      session.setSpeed(factor);
    },

    getState(): ReplayState {
      return session.getState();
    },

    getStore(): RecorderStore {
      return store;
    },

    getActionCount(): number {
      return actions.length;
    },

    setMapOverlay(overlay: ReplayMapOverlay | null): void {
      mapOverlayTarget = overlay;
      // Late binding: render the current refPoints state onto the
      // just-attached map (or clear the markers when detaching).
      refPointMapMarkers.refresh();
    },

    dispose(): void {
      if (disposed) {
        return;
      }
      disposed = true;

      // The session stops the engine, detaches its bridge, restores the
      // GPS marker scene source, releases the Recorder layers (see
      // wireRecorderLayers) and tears the replay scene down last. It runs
      // even when a ref point teardown throws.
      runAllThenThrow([
        unsubscribeRefPoints,
        () => refPointMapMarkers.unsubscribe(),
        () => session.dispose(),
      ]);
      log.info('Replay mode disposed');
    },
  };

  return controller;
}

/**
 * The ref point subscribers and the replay minimap's ref point markers. The
 * minimap renders the refPoints state through the SAME shared renderer as
 * the live and summary maps; the overlay binds late via setMapOverlay
 * (which refreshes). The replayed startSession action carries the ORIGINAL
 * session's start time, so its captures render red and imported sidecar
 * points green. When wiring throws, the started session is disposed and
 * the error rethrown, since no controller exists yet to release it.
 */
function wireRefPointLayers(
  store: RecorderStore,
  session: ReplaySessionController,
  getMap: () => LeafletMap | null
): {
  readonly unsubscribeRefPoints: () => void;
  readonly refPointMapMarkers: ReturnType<typeof wireRefPointMapMarkers>;
} {
  let unsubscribeRefPoints: (() => void) | null = null;
  try {
    unsubscribeRefPoints = wireRefPointSubscribers(store, refPointVisualizer);
    const refPointMapMarkers = wireRefPointMapMarkers(store, {
      getMap,
      getStartTime: () =>
        store.getState().recording.sessionMetadata?.startTime ??
        Number.MAX_SAFE_INTEGER,
      // In-AR map markers are enlarged for readability.
      dotSizePx: 20,
    });
    return { unsubscribeRefPoints, refPointMapMarkers };
  } catch (err) {
    const wired = unsubscribeRefPoints;
    releaseThenRethrow(err, [() => wired?.(), () => session.dispose()]);
  }
}

/**
 * Run every release step, log a release failure, then rethrow the original
 * error, so the caller learns why wiring failed.
 */
function releaseThenRethrow(
  err: unknown,
  steps: ReadonlyArray<() => void>
): never {
  try {
    runAllThenThrow(steps);
  } catch (releaseErr) {
    log.warn('Replay release after a failed wiring step failed', releaseErr);
  }
  throw err;
}

// ---------------------------------------------------------------------------
// Recorder layers on the replay scene
// ---------------------------------------------------------------------------

interface RecorderLayerDeps {
  readonly store: RecorderStore;
  readonly container: HTMLElement;
  readonly frameBlobSource: Awaited<
    ReturnType<typeof createZipFrameBlobSource>
  > | null;
  readonly mapOverlay: NonNullable<ReplaySessionLayers['mapOverlay']>;
}

/**
 * The Recorder's own layers on the framework replay scene: the AR-space
 * content correction, the ref point scene source, the frame tiles, the
 * occupancy stack, the stats overlay and the measurements. Each optional layer is
 * best-effort: a failure is logged and replay goes on without it. A step
 * that throws anyway releases the layers already wired, with the same list
 * as dispose, and the error is rethrown.
 */
function wireRecorderLayers(
  scene: ReplaySceneHandles,
  deps: RecorderLayerDeps
): ReplaySessionLayers {
  const { store } = deps;
  let correction: ReturnType<typeof wireArSpaceCorrection> | null = null;
  let revisit: ReplayRevisitRegistryWiring | null = null;
  let disposeFrameTiles: (() => void) | null = null;
  let occupancyStack: OccupancyStackHandle | null = null;
  let stats: { dispose(): void } | null = null;
  let disposeMeasurements: (() => void) | null = null;
  // Every layer is released even when an earlier one throws. The ref point
  // scene source goes back to the live default BEFORE the session tears the
  // replay scene down, so no visualizer can parent a marker into a disposed
  // scene, and a later live AR session gets the default wiring back. The
  // ref point meshes are cleared first, while the source is still this
  // scene: a kept mesh would be reused by the next replay's diff and stay in
  // this disposed scene, so a second replay of the same recording would
  // show no ref points.
  const releaseSteps = (): Array<() => void> => [
    () => disposeMeasurements?.(),
    () => disposeFrameTiles?.(),
    () => occupancyStack?.dispose(),
    () => stats?.dispose(),
    () => refPointVisualizer.clearAll(),
    () => refPointVisualizer.setSceneSource(null),
    () => revisit?.dispose(),
    () => correction?.dispose(),
  ];

  try {
    // AR-space content correction, the same wiring as live: the recorded
    // relocalization observations move the fused markers and the frame
    // tiles of the old frame back onto their place, as they did in the
    // session. The setting is re-read per replay. Best-effort: a wiring
    // failure is logged inside and replay goes on uncorrected.
    correction = wireArSpaceCorrection({
      arWorldGroup: scene.arWorldGroup,
      store,
      enabled: loadRecordingOptions().arSpaceCorrection.applyEnabled,
    });

    // Revisit drift correction registry, the same re-placement as live:
    // recorded `gpsData/revisitCorrectionReceived` actions re-place the
    // frame tiles placed before them, and every write still reaches the
    // AR-space correction hook so relocalizations compose on top.
    revisit = wireReplayRevisitRegistry(
      scene.arWorldGroup,
      store,
      correction.onPlaced
    );

    // The replay scene OWNS its scene graph, so the scene-reading singleton
    // visualizers must be pointed at the replay references explicitly (the
    // session does this for the GPS event markers, parented under
    // markerParent).
    refPointVisualizer.setSceneSource(() => scene.scene);

    disposeFrameTiles = wireReplayFrameTiles(scene, deps, revisit.onPlaced);
    occupancyStack = wireReplayOccupancy(scene, store);
    stats = mountStatsOverlay(deps.container, store);
    disposeMeasurements = wireReplayMeasurements(
      store,
      correction.arContent ?? scene.arWorldGroup
    );
  } catch (err) {
    releaseThenRethrow(err, releaseSteps());
  }

  // The fused markers go to the revisit correction with their pose time, as
  // live (wire-ar-scene.ts), so a recorded drift correction re-places them
  // like the tiles.
  const fusedPlaced = revisit.onPlaced;
  return {
    markerParent: correction.arContent,
    ...(fusedPlaced ? { onFusedPlaced: fusedPlaced } : {}),
    mapOverlay: deps.mapOverlay,
    dispose(): void {
      runAllThenThrow(releaseSteps());
    },
  };
}

interface ReplayRevisitRegistryWiring {
  readonly onPlaced: ReturnType<typeof wireArSpaceCorrection>['onPlaced'];
  dispose(): void;
}

/**
 * Revisit correction registry for replay: follows `gpsData/revisitCorrectionReceived`
 * actions re-dispatched into the replay store and re-places frame tiles just as
 * live does. Best-effort: on a wiring failure, logs a warning and falls back
 * to `arSpacePlaced` directly.
 */
function wireReplayRevisitRegistry(
  arWorldGroup: ReplaySceneHandles['arWorldGroup'],
  store: RecorderStore,
  arSpacePlaced: ReturnType<typeof wireArSpaceCorrection>['onPlaced']
): ReplayRevisitRegistryWiring {
  let registry: ReturnType<typeof createRevisitCorrectionRegistry> | null =
    null;
  try {
    registry = createRevisitCorrectionRegistry({
      group: arWorldGroup,
      ...(arSpacePlaced ? { onPlaced: arSpacePlaced } : {}),
    });
    registry.attach(store);
  } catch (err) {
    registry?.dispose();
    log.warn(
      'Revisit correction registry wiring skipped; replay continues without tile drift correction',
      err
    );
    return { onPlaced: arSpacePlaced, dispose: () => {} };
  }
  return createRevisitTilePlacement(registry, arSpacePlaced);
}

/**
 * Frame tiles for add2dImage actions, so the 2D camera frames recorded
 * during the original session reappear as textured planes in the replay
 * scene (visualization/frame-tile-stack.ts, the same stack as live). "Max
 * frame tiles" and the display divisor are re-read per replay, so an old
 * recording renders at the current setting. The tiles nearest the replay's
 * position stay, and dropped ones come back when it returns to them.
 * Best-effort: returns null when there is no frame source or wiring fails.
 */
function wireReplayFrameTiles(
  scene: ReplaySceneHandles,
  deps: RecorderLayerDeps,
  onContentPlaced: ReturnType<typeof wireArSpaceCorrection>['onPlaced']
): (() => void) | null {
  if (!deps.frameBlobSource) return null;
  try {
    const { divisor, maxTiles } = loadRecordingOptions().frameTileDisplay;
    return wireFrameTileStack({
      arWorldGroup: scene.arWorldGroup,
      store: deps.store,
      blobSource: deps.frameBlobSource,
      divisor,
      maxTiles,
      keep: 'nearest',
      ...(onContentPlaced ? { onPlaced: onContentPlaced } : {}),
    });
  } catch (err) {
    log.warn(
      'Frame tile visualizer wiring skipped; replay continues without frame tiles',
      err
    );
    return null;
  }
}

/** The recorded measurements, drawn as they were live. Best-effort like the
 *  frame tiles. */
function wireReplayMeasurements(
  store: RecorderStore,
  parent: Parameters<typeof wireMeasurementDisplay>[1]
): (() => void) | null {
  try {
    return wireMeasurementDisplay(store, parent);
  } catch (err) {
    log.warn(
      'Measurement wiring skipped; replay continues without measurements',
      err
    );
    return null;
  }
}

/**
 * Occupancy stack: recordDepthSample actions re-dispatched during replay
 * rebuild the voxel grid in the replay scene, through the same stack as
 * live (visualization/occupancy-stack.ts), at the user's CURRENT settings:
 * re-quantizable per replay without re-capturing (the depth cadence
 * likewise). Recordings made before intrinsics capture carry no
 * projectionMatrix, so their samples are skipped and the grid simply stays
 * empty. Live occlusion is live-AR-only (replay has no depth stream); the
 * stack honours only the persistent flag. Best-effort like the frame
 * tiles; `loadRecordingOptions` is self-defending (validated default on
 * any storage error).
 */
function wireReplayOccupancy(
  scene: ReplaySceneHandles,
  store: RecorderStore
): OccupancyStackHandle | null {
  try {
    const replayOptions = loadRecordingOptions();
    return wireOccupancyStack({
      arWorldGroup: scene.arWorldGroup,
      store,
      occupancy: replayOptions.occupancy,
      depthIntervalMs: replayOptions.depth.intervalMs,
      showCubes: true,
      logContext: 'during replay',
    });
  } catch (err) {
    log.warn(
      'Occupancy grid wiring skipped; replay continues without depth cubes',
      err
    );
    return null;
  }
}

/**
 * Perf stats overlay (visualization.statsOverlay): the one visualization
 * toggle that ALSO applies to replay, since replay frame time matters for
 * the same investigation as live frame time. The
 * replay scene's render loop is module-private in the framework, so the
 * panels are advanced by their own rAF loop; rAF fires once per browser
 * frame, so the measured cadence equals the replay render cadence.
 * Best-effort like the other layers.
 */
function mountStatsOverlay(
  container: HTMLElement,
  store: RecorderStore
): { dispose(): void } {
  let statsOverlay: PerfStatsOverlayHandle | null = null;
  let statsRafId: number | null = null;
  let unwireRevisitRow: (() => void) | null = null;
  try {
    if (loadRecordingOptions().visualization.statsOverlay) {
      statsOverlay = createPerfStatsOverlay(container);
      // The live revisit row: the recorded correction the replay applied,
      // or how many it ignored ("Ignore loop closures").
      unwireRevisitRow = wireRevisitStatsRow(store, statsOverlay);
      const statsTick = (): void => {
        statsOverlay?.update();
        statsRafId = requestAnimationFrame(statsTick);
      };
      statsRafId = requestAnimationFrame(statsTick);
    }
  } catch (err) {
    log.warn('Stats overlay skipped; replay continues without it', err);
  }
  return {
    dispose(): void {
      if (statsRafId !== null) {
        cancelAnimationFrame(statsRafId);
        statsRafId = null;
      }
      unwireRevisitRow?.();
      unwireRevisitRow = null;
      statsOverlay?.dispose();
    },
  };
}
