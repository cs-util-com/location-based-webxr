/**
 * Everything the recorder hangs into a live AR scene, in one place.
 *
 * This is the second half of Enter-AR: `main.ts` negotiates the session and
 * hands over the scene objects `initAR` produced, and this module attaches
 * the recorder's visualizers, grids and subscribers to them. Each block
 * registers its own teardown with the injected `ArSessionScope`, so entering
 * AR again unwinds all of it without a single line here knowing about that.
 *
 * Read-once semantics: every `recordingOptions` value below is read at
 * Enter-AR, not per frame. Toggling a setting mid-session therefore applies
 * on the NEXT Enter-AR, which is the documented behaviour for the
 * `visualization` group (replay is never gated).
 *
 * The deps are all data — scene handles, options, and the two shared records.
 * There are deliberately no UI callbacks in here: anything that needs to talk
 * to the user belongs on the `main.ts` side of the seam.
 */

import type * as THREE from 'three';

import { DepthOccluder } from 'gps-plus-slam-app-framework/ar/depth-occluder';
import { registerXrFrameUpdate } from 'gps-plus-slam-app-framework/ar/xr-frame-loop';
import {
  getArWorldGroup,
  getCurrentArPose,
  getDepthInfoFromFrame,
  getScene,
  type CameraFrameCaptureConfig,
} from 'gps-plus-slam-app-framework/ar/webxr-session';
import type { QrLevelLookupState } from '../qr/qr-level-source';
import {
  selectAlignmentMatrix,
  selectGpsPositions,
  selectZeroReference,
} from 'gps-plus-slam-app-framework/state/app-selectors';
import { gpsEventVisualizer } from 'gps-plus-slam-app-framework/visualization/gps-event-markers';
import { createCameraFollower } from 'gps-plus-slam-app-framework/visualization/camera-follower';
import { createAlignmentLerper } from 'gps-plus-slam-app-framework/visualization/alignment-lerper';
import { createGpsCompassCubes } from 'gps-plus-slam-app-framework/visualization/gps-compass-cubes';
import { createPerfStatsOverlay } from 'gps-plus-slam-app-framework/visualization/perf-stats-overlay';

import type { ArSessionScope } from '../utils/ar-session-scope';
import type { ArSessionResources } from './ar-session-resources';
import type { RecorderStore } from '../state/recorder-store';
import type { RecordingOptions } from '../state/recording-options';
import { wireRefPointViews } from '../ui/ref-point-view-wiring';
import { refPointVisualizer } from '../visualization/ref-point-visualizer';
import { FrameBlobCache } from '../visualization/frame-blob-cache';
import { wireFrameTileStack } from '../visualization/frame-tile-stack';
import { wireMeasurementDisplay } from '../visualization/wire-measurement-display';
import { wireOccupancyStack } from '../visualization/occupancy-stack';
import {
  getOccupancyGrid,
  setOccupancyGrid,
} from '../state/occupancy-grid-provider';
import type { SurveyPointSource } from '../survey-points/survey-point-source';
import { wireSurveyPointDisplay } from '../survey-points/wire-survey-point-display';
import { wireSurveyPointLoading } from '../survey-points/wire-survey-point-loading';
import { wireQrRecording } from '../qr/wire-qr-recording';
import { wireArSpaceCorrection } from './wire-ar-space-correction';
import { wireRevisitCorrection } from './wire-revisit-correction';
import { wireRevisitStatsRow } from './revisit-stats-row';
import { createGpsExtentTracker } from 'gps-plus-slam-app-framework/state/gps-extent-tracker';

/**
 * Byte cap of the live frame-blob cache. The tile wirer processes frames
 * tail-first and never re-reads a blob once its tile is decoded, so evicting
 * the oldest blobs is safe, and a multi-hour session does not keep every
 * JPEG in memory.
 */
const LIVE_FRAME_BLOB_CACHE_MAX_BYTES = 64 * 1024 * 1024;

/**
 * Opacity of the GPS spheres and the compass cubes, relative to the
 * framework's own look. They lie over the camera image: at 0.65 a sphere is
 * still found at once and a text behind it can be read; at 0.5 the yellow
 * spheres and the white letters are lost on a bright wall, at 0.8 the letters
 * still cover what is behind them.
 */
const DEBUG_OVERLAY_OPACITY_SCALE = 0.65;

/**
 * The alignment the save-time QR mint places a code through, read live from
 * `state`: the matrix, the zero, the fix count and the GPS extent `tracker`
 * folds, bounded by the device's own movement (its odometry extent).
 */
export function readQrMintAlignment(
  state: ReturnType<RecorderStore['getState']>,
  tracker: ReturnType<typeof createGpsExtentTracker>
) {
  return {
    alignmentMatrix: selectAlignmentMatrix(state),
    zero: selectZeroReference(state),
    alignmentSampleCount: selectGpsPositions(state).length,
    gpsExtentM: tracker.updateFromState(state),
  };
}

export interface WireArSceneDeps {
  /** Alignment-following group; raw-WebXR content parents here. */
  readonly arWorldGroup: THREE.Group;
  /** Scene root; only GPS-aligned, non-rotating content parents here. */
  readonly arScene: THREE.Scene;
  /** The `#app` dom-overlay root the stats overlay composites into. */
  readonly appContainer: HTMLElement;
  readonly options: RecordingOptions;
  /** Draw the measured surface as lines that show which spots have enough
   *  photos (a scan for a splat). Not an option: a recording carries those. */
  readonly viewCoverage?: boolean | undefined;
  /** Teardown registry — every block below registers into it. */
  readonly scope: ArSessionScope;
  /** Slots the blocks below fill and their disposers null out again. */
  readonly resources: ArSessionResources;
  /** The live store, reset at each new recording. */
  readonly store: RecorderStore;
  /** What a scanned code's level lookup did — routed to the HUD, so a code
   *  the session cannot use says so instead of being silent. */
  readonly onQrLevelState?: (text: string, state: QrLevelLookupState) => void;
  /** QR store state changed (once per animation frame at most) - HUD refresh. */
  readonly onQrStateChanged?: () => void;
  /** Each QR camera capture's cost, for the perf samples. */
  readonly onQrCaptureTiming?: NonNullable<
    CameraFrameCaptureConfig['onCaptureTiming']
  >;
  /** Whom to ask for official survey points; absent or empty is off
   *  (`?surveyPoints=1` alone turns it on). */
  readonly surveyPointSources?: readonly SurveyPointSource[];
}

export function wireArScene({
  arWorldGroup,
  arScene,
  appContainer,
  options,
  viewCoverage,
  scope,
  resources,
  store,
  onQrLevelState,
  onQrStateChanged,
  onQrCaptureTiming,
  surveyPointSources = [],
}: WireArSceneDeps): void {
  // Issue 4: Create alignment lerper for smooth alignment transitions
  resources.alignmentLerper = createAlignmentLerper(arWorldGroup);
  scope.add('Alignment lerper', () => {
    resources.alignmentLerper?.dispose();
    resources.alignmentLerper = null;
  });

  // Issue 8: CameraFollower sits at scene root (not arWorldGroup) — it tracks
  // the camera position but stays GPS-aligned (identity rotation), so the map
  // and compass cubes don't rotate with the camera or alignment matrix.
  resources.cameraFollower = createCameraFollower(arScene);
  scope.add('Camera follower', () => {
    resources.cameraFollower?.dispose();
    resources.cameraFollower = null;
  });

  // Live debug-overlay visibility (recording-options `visualization`, read
  // ONCE here at Enter-AR - toggling mid-session applies on the next
  // Enter-AR, not retroactively; replay is never gated).
  const viz = options.visualization;

  // Perf stats overlay.
  // Mounted into the #app dom-overlay root so it composites over the AR
  // view; advanced once per XR frame in the `callbacks.onFrame` tick.
  scope.wire('Stats overlay', viz.statsOverlay, () => {
    resources.statsOverlay = createPerfStatsOverlay(appContainer);
    return () => {
      resources.statsOverlay?.dispose();
      resources.statsOverlay = null;
    };
  });

  // Compass cubes — recorder-side skip. Nothing non-visual depends on
  // them. The follower must exist first (the cubes parent into its
  // object3D); registering their disposal closes the old reset-gap where
  // the cubes were only freed transitively via the follower.
  const follower = resources.cameraFollower;
  scope.wire('Compass cubes', viz.compassCubes, () => {
    const cubes = createGpsCompassCubes(follower.object3D, {
      opacityScale: DEBUG_OVERLAY_OPACITY_SCALE,
    });
    return () => cubes.dispose();
  });

  // AR-space content correction (`arSpaceCorrection.applyEnabled`, read
  // once here). The relocalization feed records every jump either way; this
  // moves the content placed before a jump back onto its physical place:
  // the fused GPS markers through `arContent`, the frame tiles and the QR
  // debug objects through `onPlaced` (they keep their own basis nodes).
  const correction = wireArSpaceCorrection({
    arWorldGroup,
    store,
    enabled: options.arSpaceCorrection.applyEnabled,
  });
  scope.add('AR-space correction', () => correction.dispose());
  const { arContent, onPlaced } = correction;

  // Revisit correction (`revisitCorrection.enabled`, default off, read once
  // here): a worker recognises revisited places in the captures and
  // corrects the drift of the raw odometry; each correction is recorded and
  // the frame tiles, cyan GPS markers and QR debug objects placed before it
  // are re-placed. `main.ts` hands it the
  // captures and depth samples through `resources.revisitCorrection`.
  scope.wire('Revisit correction', options.revisitCorrection.enabled, () => {
    resources.revisitCorrection = wireRevisitCorrection({
      arWorldGroup,
      store,
      enabled: true,
      ...(onPlaced ? { arSpacePlaced: onPlaced } : {}),
    });
    return () => {
      resources.revisitCorrection?.dispose();
      resources.revisitCorrection = null;
    };
  });

  // The stats overlay's "revisit: switch G, jump J m" row, with the overlay
  // and the revisit correction both on: the latest stored correction, read
  // next to the frame time its re-placement costs.
  const statsOverlay = resources.statsOverlay;
  if (statsOverlay !== null) {
    scope.wire('Revisit stats row', options.revisitCorrection.enabled, () =>
      wireRevisitStatsRow(store, statsOverlay)
    );
  }
  // Both corrections see each tile; either may be off. The revisit
  // correction hands every write it makes to the AR-space hook, so a
  // relocalization stays applied on top of a later drift correction.
  const tilePlaced = resources.revisitCorrection?.onPlaced ?? onPlaced;
  // The cyan GPS markers: in `arContent` when the AR-space correction is
  // on, and handed to the revisit correction with their pose time when it
  // is on, so a drift correction re-places them like the tiles.
  const revisitPlaced = resources.revisitCorrection?.onPlaced;
  if (arContent !== null || revisitPlaced !== undefined) {
    const markerGroup = arContent ?? arWorldGroup;
    gpsEventVisualizer.setSceneSource({
      getScene,
      getArWorldGroup: () => markerGroup,
      ...(revisitPlaced ? { onFusedPlaced: revisitPlaced } : {}),
    });
    scope.add('GPS marker content group', () =>
      gpsEventVisualizer.setSceneSource(null)
    );
  }

  // GPS+VIO alignment spheres: NOT skipped (their snapshot positions feed
  // the session-summary map at stop); while off, the framework builds no
  // sphere at all. Live only; replay keeps them visible because clearAll
  // resets the shared singleton's visibility each time it clears.
  gpsEventVisualizer.setVisible(viz.gpsAlignmentMarkers);
  // Fainter in the live scene only: the replay shares the singleton.
  gpsEventVisualizer.setOpacityScale(DEBUG_OVERLAY_OPACITY_SCALE);
  scope.add('GPS marker opacity', () => gpsEventVisualizer.setOpacityScale(1));

  // Ref-point views (3D spheres + live-map markers): AR-scoped and wired
  // again at each new recording. Session-scoped views missed imports that
  // finished before the first recording.
  resources.refPointViews = wireRefPointViews(store, {
    visualizer: refPointVisualizer,
    getMap: () => resources.mapOverlay?.getLeafletMap() ?? null,
  });
  scope.add('Ref-point views', () => {
    resources.refPointViews?.unsubscribe();
    resources.refPointViews = null;
  });

  // F3.5d — frame tiles in the live AR scene, the same stack as replay
  // (visualization/frame-tile-stack.ts). The frame-blob cache they read is
  // created here and published in `resources.liveFrameBlobs`, which
  // handleImageCaptured fills; skipping the tiles therefore skips the cache
  // and never affects capture. maxTiles is the cap on tiles; the
  // divisor is read once at Enter-AR with the other viz settings.
  scope.wire('Frame tile visualizer', viz.frameTiles, () => {
    const blobs = new FrameBlobCache({
      maxBytes: LIVE_FRAME_BLOB_CACHE_MAX_BYTES,
    });
    const unwire = wireFrameTileStack({
      arWorldGroup,
      store,
      blobSource: (imageFile) => Promise.resolve(blobs.get(imageFile) ?? null),
      divisor: options.frameTileDisplay.divisor,
      maxTiles: options.frameTileDisplay.maxTiles,
      keep: 'newest',
      ...(tilePlaced ? { onPlaced: tilePlaced } : {}),
    });
    resources.liveFrameBlobs = blobs;
    return () => {
      // Drop the cache first: a throwing teardown must not leave it in its
      // slot, where later sessions with the tiles off would keep filling it.
      blobs.clear();
      resources.liveFrameBlobs = null;
      unwire();
    };
  });

  // Occupancy stack (visualization/occupancy-stack.ts — the same stack as
  // replay). Always wired: the occupancyCubes toggle gates only the rendered
  // debug cubes; the grid itself is always built and fed, because COLMAP
  // export and other non-visualizer consumers read it via getOccupancyGrid().
  // Settings are read at construction so a changed value applies on the next
  // Enter-AR (same source main.ts uses for arCrashIsolation).
  scope.wire('Occupancy grid', true, () => {
    const stack = wireOccupancyStack({
      arWorldGroup,
      store,
      occupancy: options.occupancy,
      depthIntervalMs: options.depth.intervalMs,
      showCubes: viz.occupancyCubes,
      viewCoverage,
    });
    const { onCapture } = stack;
    resources.viewCoverage = onCapture && { onCapture };
    // Publish the single live grid so non-visualizer consumers (the COLMAP
    // ZIP contributor, future floor/nav-mesh builders) can read it without a
    // one-off reference - the provider is the ONLY cross-module handle to
    // the grid; the teardown clears it back to null LAST.
    setOccupancyGrid(stack.grid);
    return () => {
      resources.viewCoverage = null;
      stack.dispose();
      setOccupancyGrid(null);
    };
  });

  // Official survey points around the user (`?surveyPoints=1` only). They are
  // placed by GPS, so they go into the scene root like the reference points.
  // The occupancy grid above gives the floor under the user.
  scope.wire('Survey points', surveyPointSources.length > 0, () => {
    const stopDisplay = wireSurveyPointDisplay({
      store,
      scene: arScene,
      getGrid: getOccupancyGrid,
      getCameraPosition: () => {
        const position = getCurrentArPose()?.position;
        return position ? [position.x, position.y, position.z] : null;
      },
    });
    resources.stopSurveyPointLoading = wireSurveyPointLoading({
      store,
      sources: surveyPointSources,
      fetchImpl: (...args) => fetch(...args),
      now: Date.now,
    });
    return () => {
      resources.stopSurveyPointLoading?.();
      resources.stopSurveyPointLoading = null;
      stopDisplay();
    };
  });

  // The points, lines and areas of the measuring mode. They stay in view when
  // the mode is closed, so they can be checked from other sides.
  scope.wire('Measurements', true, () =>
    wireMeasurementDisplay(store, arContent ?? arWorldGroup)
  );

  // Live CPU-depth occluder (opt-in — occupancy.liveOcclusion). The
  // full-screen depth-write path (v1): each frame we read the full depth and
  // feed it to the occluder, whose clip-space mesh writes gl_FragDepth so the
  // real surface hides ALL virtual content behind it — like the persistent
  // mesh, but for the surface the camera sees *this* frame. A per-frame
  // throw is tolerated too (the frame registry is try/catch-safe per
  // callback). The on-device occlusion render is still being brought up,
  // so the checkbox stays experimental.
  scope.wire('Live depth occluder', options.occupancy.liveOcclusion, () => {
    const occluder = new DepthOccluder();
    // The mesh's vertex shader ignores transforms, but parenting under
    // arWorldGroup keeps it in the AR render pass alongside the content.
    arWorldGroup.add(occluder.getOcclusionMesh());
    const unregisterFrame = registerXrFrameUpdate(
      // The frame loop already read this frame's viewer pose; reuse it.
      ({ frame, pose }) => {
        const depthInfo = getDepthInfoFromFrame(frame, pose);
        if (depthInfo) occluder.update(depthInfo);
      }
    );
    return () => {
      unregisterFrame();
      occluder.dispose();
    };
  });

  // Live QR RAW recording + WS-5 debug viz (opt-in). Gated on the operator
  // setting; the camera-frame callback was registered before initAR.
  scope.wire('QR recording', options.qr.enabled, () => {
    // Incremental, and it starts over by itself when a new recording or a
    // tracking restart hands it a new GPS list.
    const gpsExtent = createGpsExtentTracker();
    const unsubscribeQrRecording = wireQrRecording({
      store,
      getArWorldGroup,
      pageLocation: location,
      qr: options.qr,
      setProducer: (producer) => {
        resources.qrProducer = producer;
      },
      // Read live, never recorded: the save-time mint places a code through
      // the first alignment at or after its last sighting whose GPS extent
      // reaches the shared floor (40 m, D34), else the alignment at save or as its odometry segment
      // closed (D28 revised), and an alignment matrix is a DERIVED value
      // that must not enter the action stream (decision D-A). No GPS
      // accuracy is supplied, so minted levels carry none.
      readAlignment: () => readQrMintAlignment(store.getState(), gpsExtent),
      // A code whose level is missing, unreachable or not ours must SAY so
      // on the HUD. Without this the level-consuming mode is silent for
      // exactly the codes it cannot use, which is the failure the QR row was
      // added to end.
      ...(onQrStateChanged ? { onQrStateChanged } : {}),
      onLevelState: (text, state) => {
        onQrLevelState?.(text, state);
      },
      setSightingFeeder: (feeder) => {
        resources.qrSightingFeeder = feeder;
      },
      // The debug cube is re-dated at each sighting: both corrections see it.
      ...(tilePlaced ? { onDebugObjectPlaced: tilePlaced } : {}),
      ...(onQrCaptureTiming ? { onCaptureTiming: onQrCaptureTiming } : {}),
    });
    return () => {
      unsubscribeQrRecording();
      resources.qrProducer = null;
      resources.qrSightingFeeder = null;
    };
  });
}
