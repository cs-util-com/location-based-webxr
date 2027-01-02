/**
 * Recording Session Handlers
 *
 * Encapsulates all recording-session lifecycle state and event handlers.
 *
 * The factory pattern allows main.ts to inject dependencies that change
 * over the app lifecycle (store, scenario name, recording options, etc.).
 *
 * All other dependencies (sensors, storage, UI) are imported directly —
 * the same modules they were imported from in main.ts.
 */

import {
  resetCoordinatorState,
  createGpsPositionHandler,
  updateDeviceOrientation,
} from 'gps-plus-slam-app-framework/state/gps-event-coordinator';
import { startSession } from 'gps-plus-slam-app-framework/state/recording-slice';
import {
  recordDiagnostic,
  resetSlamAppState,
} from 'gps-plus-slam-app-framework/state';
import type { RecorderStore } from '../state/recorder-store';
import { wireStoreSubscribers } from 'gps-plus-slam-app-framework/state/store-subscribers';
import type { RecordingOptions } from '../state/recording-options';
import { formatTimestamp } from 'gps-plus-slam-app-framework/storage/file-system-utils';
import {
  startSession as startStorageSession,
  getCurrentScenarioHandle,
} from '../storage/scenario-storage';
import { getSaveFileHandle } from '../storage/external-file-storage';
import { createSyncManager } from '../storage/sync-manager';
import { syncScenarioSessionToExternalZip } from '../storage/scenario-zip-export';
import {
  startGpsWatch,
  startOrientationWatch,
} from 'gps-plus-slam-app-framework/sensors/gps';
import { geolocationPermissionState } from 'gps-plus-slam-app-framework/sensors/permission-state';
import {
  startAbsoluteOrientationWatch,
  getLatestAbsoluteOrientation,
} from 'gps-plus-slam-app-framework/sensors/absolute-orientation';
import { createGpsErrorHandler } from 'gps-plus-slam-app-framework/sensors/gps-error-handler';
import {
  getCurrentArPose,
  startImageCapture,
  startDepthCapture,
} from 'gps-plus-slam-app-framework/ar/webxr-session';
import {
  createImageQualityAnalyzer,
  type ImageQualityClient,
} from './image-quality-client';
import { createWriteFailureTracker } from '../storage/write-failure-tracker';
import { createCaptureFailureTracker } from 'gps-plus-slam-app-framework/ar/capture-failure-tracker';
import {
  showRecordingControls,
  setStopButtonBusy,
  showError,
  updateStatus,
  updateSyncStatus,
  setAbsCompassStatus,
} from '../ui/hud';
import type { QrSightingFeeder } from '../qr/qr-sighting-feeder';
import { showConfirmDialog } from '../ui/confirm-dialog';
import {
  disableBeforeUnloadWarning,
  enableBeforeUnloadWarning,
  pushScreenState,
} from '../ui/navigation';
import { shareSessionZip } from '../ui/session-summary';
import { showToast, TOAST_DURATION_ERROR } from '../ui/toast';
import {
  noteRecordingNotDelivered,
  recordingDelivered,
} from './pending-export-marks';
import { pickedZipHandles } from '../storage/picked-zip-handles';
import { sessionLockKey } from '../storage/session-folders';
import { requestPersistentStorage } from '../storage/storage-space';
import {
  selectSessionExport,
  stopReset,
  zipShared,
} from '../state/session-export-slice';
import { selectSavingPositions } from '../state/photo-positions-slice';
import { gpsEventVisualizer } from 'gps-plus-slam-app-framework/visualization/gps-event-markers';
import { refPointVisualizer } from '../visualization/ref-point-visualizer';
import { createLogger } from 'gps-plus-slam-app-framework/utils/logger';
import { FALLBACK_SCENARIO, type SessionRuntime } from './session-runtime';
import { buildZipContributors } from './zip-contributors';
import {
  performStop,
  startPackaging,
  type StopRecordingDeps,
  stopAbsCompassHudUpdates,
  stopLiveFeeds,
} from './stop-recording';
import type { DiagnosticNote } from 'gps-plus-slam-app-framework/state';
import type { PerfSampleWindow } from './perf-sample-window';
import { createSessionLogCollector } from './session-log-collector';
import type { LatLong, Matrix4 } from 'gps-plus-slam-app-framework/core';
import { magneticHeadingFromEnuQuat } from 'gps-plus-slam-app-framework/core';
import type { LeafletMapOverlay } from 'gps-plus-slam-app-framework/visualization/leaflet-map-overlay';
import type { MapData } from 'gps-plus-slam-app-framework/visualization/map-data';

const log = createLogger('RecordingSession');

/** AbsCompass HUD refresh cadence. 5 Hz — readable, no DOM thrash. Immutable
 *  config, so it is module-level; the timer *handle* it drives is per-instance
 *  state owned by the factory closure (see `createRecordingSessionHandlers`). */
const ABS_COMPASS_HUD_INTERVAL_MS = 200;

/** How long a new recording waits for the last one's browser copy to go. It
 *  takes a moment; a storage that hangs must not keep the person. */
const POSITIONS_END_MS = 3000;

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface RecordingSessionDeps {
  /** The app's one live store, reset at the start of each recording. */
  getStore: () => RecorderStore;
  /**
   * Swap the off-thread image-quality analyzer for the CURRENT recording
   * (or clear it with `null`). Recordings start/stop within one AR session,
   * so the per-recording Worker cannot be an initAR-time constant — main.ts
   * passes initAR a stable wrapper delegating to the ref this setter writes.
   */
  setImageQualityAnalyzer: (
    analyzer: ImageQualityClient['analyze'] | null
  ) => void;
  /** Read the current recording options (owned by main.ts). */
  getRecordingOptions: () => RecordingOptions;
  /** Access the map overlay (may be null if AR not started). */
  getMapOverlay: () => LeafletMapOverlay | null;
  /** The session QR sighting fold, or null when QR recording is off. */
  getQrSightingFeeder: () => QrSightingFeeder | null;
  /** Read session notes from UI. */
  getSessionNotes: () => string;
  /** Wait for GPS zero reference (polling store, owned by main.ts). */
  waitForZeroReference: (timeoutMs?: number) => Promise<LatLong | null>;
  /** Load and display prior ref points from a scenario. */
  loadAndDisplayRefPoints: (
    handle: FileSystemDirectoryHandle
  ) => Promise<{ refPointCount: number; observationCount: number }>;
  /** Push a failure tracker's summary line; reads, never clears. */
  collectTrackerErrors: (
    tracker: { getTotalFailureCount(): number } | null,
    describe: (count: number) => string,
    errors: string[]
  ) => void;
  /** Apply alignment matrix to AR scene (passed to store subscribers). */
  applyAlignmentMatrix: (matrix: Matrix4) => void;
  /** Optional callback for each new GPS lat/lng (proximity detection). */
  onNewGpsLatLng?: (lat: number, lng: number) => void;
  /**
   * End the WebXR session at Stop (the framework's `endARSession`); safe
   * when none is running.
   */
  endArSession: () => Promise<void>;
  /**
   * Start this recording's perf samples, writing each note through
   * `dispatchNote` into the recording's store. Main owns the window's
   * sources (frames, renderer, scene counts); null starts none.
   */
  startPerfSamples: (
    dispatchNote: (note: DiagnosticNote) => void
  ) => PerfSampleWindow | null;
  /**
   * Write this recording's one `device-info` note through `dispatchNote`.
   * Main reads the device, the XR session and the build.
   */
  recordDeviceInfo: (dispatchNote: (note: DiagnosticNote) => void) => void;
  /**
   * Start this recording's revisit correction notes, writing through
   * `dispatchNote`; `onSwitchApplied` gets each dispatched switch's apply
   * time. Null (or no dep) when the correction is off.
   */
  startRevisitNotes?: (
    dispatchNote: (note: DiagnosticNote) => void,
    onSwitchApplied: (applyMs: number) => void
  ) => { finish(): void } | null;
  /**
   * True when the user is not asked to care for GPS: a missing fix and a
   * failing GPS watch then go to the log only, never on screen. What is
   * recorded does not change.
   */
  quietGps?: boolean;
  /** See `StopRecordingDeps`; absent when it is switched off. */
  startPhotoPositions?: StopRecordingDeps['startPhotoPositions'];
  /** See `StopRecordingDeps`; only a scan for a splat has it. */
  handOverScan?: StopRecordingDeps['handOverScan'];
}

export interface RecordingSessionHandlers {
  /** Start a new recording session. */
  handleStartRecording(): Promise<void>;
  /**
   * Stop the current recording session. Resolves to the summary's errors
   * (empty when nothing is missing); a call made while a Stop runs gets that
   * Stop's promise.
   */
  handleStopRecording(): Promise<readonly string[]>;
  /** Handle back-button press during recording (confirmation dialog). */
  handleBackDuringRecording(): Promise<void>;
  /**
   * The summary's zip button: share the ready zip, or retry a failed
   * packaging. Does nothing while a zip is being built.
   */
  handleSharePressed(): Promise<void>;
  /** The finished zip of that recording, or null: not built yet, or gone with
   *  the next recording. */
  keptZipOf(sessionName: string | null): Blob | null;

  /**
   * True for the whole Stop teardown. `isRecording` stays true after Stop
   * has flushed the action writes for the zip, so an action dispatched in
   * that window can miss it; recorders of late notes check this too.
   */
  isStopInProgress(): boolean;

  /** Get the current session name. */
  getCurrentSessionName(): string;
  /**
   * The current recording's perf samples, for the frame feed and the QR
   * capture hook, which outlive single recordings; null between recordings.
   */
  getPerfSampleWindow(): PerfSampleWindow | null;
  /** Set the current session name. */
  setCurrentSessionName(name: string): void;

  /** Record a successful image write (null-safe proxy to internal tracker). */
  recordWriteSuccess(): void;
  /** Record a failed image write (null-safe proxy to internal tracker). */
  recordWriteFailure(err: unknown): void;
  /** Record a successful image capture (null-safe proxy to internal tracker). */
  recordCaptureSuccess(): void;
  /** Record a failed image capture (null-safe proxy to internal tracker). */
  recordCaptureFailure(): void;

  /**
   * Redraw and re-center the live map from the current recording's store,
   * once. Main calls it after showing the map, because the trajectory is
   * not redrawn on GPS ticks while the map is hidden. A no-op between
   * recordings.
   */
  refreshMap(): void;

  /** End the calculation of the photo positions; the finished pieces are
   *  added to the zip. */
  skipPhotoPositions(): void;
  /**
   * End it and write nothing, because the person goes on. A write that has
   * begun goes on. Resolves once the browser copy of the recording is dealt
   * with, or after {@link POSITIONS_END_MS}: the setup screen asks about every
   * recording the browser still holds, and this one is safe in its zip.
   */
  endPhotoPositions(): Promise<void>;

  /** Clean up recording-session state for soft reset (new recording). */
  cleanupForNewRecording(): void;
  /** Full reset of all state. */
  reset(): void;
}

/**
 * Starts the GPS watch unless the browser would ask the user for it. For a
 * recording that does without the location: the question would lie over the
 * camera picture.
 */
async function startGpsWatchUnasked(
  ...watch: Parameters<typeof startGpsWatch>
): Promise<void> {
  const state = await geolocationPermissionState();
  if (state !== 'prompt') startGpsWatch(...watch);
}

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

export function createRecordingSessionHandlers(
  deps: RecordingSessionDeps
): RecordingSessionHandlers {
  // --- State ---
  /**
   * Everything ONE recording owns. See {@link SessionRuntime}.
   *
   * Per-instance rather than module-level, so independent handler instances
   * never share or overwrite each other's resources — the factory's "no
   * module-level mutable state" invariant (see sidecar).
   */
  const runtime: SessionRuntime = {
    writeFailureTracker: null,
    captureFailureTracker: null,
    currentSessionName: '',
    syncManager: null,
    latestQrAnchorOutcomes: [],
    keptZip: null,
    photoPositions: null,
    unsubscribeStore: null,
    imageQualityClient: null,
    absCompassHudTimer: null,
    perfSamples: null,
    revisitNotes: null,
    logCollector: null,
  };

  /**
   * RE-ENTRANCY GUARDS, deliberately NOT in {@link SessionRuntime}.
   *
   * They guard a HANDLER against being entered twice, not a resource the
   * recording owns: `stopInFlight` is null again before `handleStopRecording`
   * settles, while everything in `runtime` outlives the call that created it.
   * A guard also has to stay where its handler is: travelling with an extracted
   * stop flow is precisely what it must not do, or a second entry would find a
   * fresh copy and proceed.
   */
  let backDuringRecordingInProgress = false;
  /** A double tap on Start must not run a second start beside the first. */
  let startInProgress = false;
  /** The Stop running, if any; a second Stop gets its outcome. */
  let stopInFlight: Promise<readonly string[]> | null = null;
  /**
   * The background packaging job in flight, if any. A guard like the two
   * above: a retry tap while it runs must not start a second job.
   */
  let packagingJob: Promise<boolean> | null = null;

  function launchPackaging(): void {
    const job = startPackaging(runtime, deps);
    packagingJob = job;
    void job.finally(() => {
      if (packagingJob === job) packagingJob = null;
    });
  }

  // --- Internal helpers ---

  function startAbsCompassHudUpdates(): void {
    stopAbsCompassHudUpdates(runtime);
    runtime.absCompassHudTimer = setInterval(() => {
      const reading = getLatestAbsoluteOrientation();
      if (!reading) return; // unavailable / not warmed up → leave onStatus text
      setAbsCompassStatus({
        state: 'active',
        headingDeg: magneticHeadingFromEnuQuat(reading.quaternion),
      });
    }, ABS_COMPASS_HUD_INTERVAL_MS);
  }

  /**
   * Load and visualize reference points from prior sessions in the current scenario.
   */
  async function loadPriorReferencePoints(): Promise<void> {
    const scenarioHandle = getCurrentScenarioHandle();
    if (!scenarioHandle) {
      log.warn('No scenario handle - skipping prior ref points');
      return;
    }

    try {
      // Load and dispatch BEFORE the zeroRef wait.
      // The entries live in local OPFS and the 2D map needs only lat/lon from
      // the store; only the 3D sphere placement needs GPS (the visualizer
      // stays zeroRef-gated internally). Ordering the load after the wait
      // starved the live map for up to 30 s, or entirely on timeout.
      const { refPointCount, observationCount } =
        await deps.loadAndDisplayRefPoints(scenarioHandle);
      const loadedSummary = `${refPointCount} ref points (${observationCount} observations) loaded`;

      if (!deps.quietGps) updateStatus('Waiting for GPS signal...');

      const zeroRef = await deps.waitForZeroReference(30000);

      if (!zeroRef) {
        log.warn('No zero reference after 30s - cannot display ref points');
        if (deps.quietGps) return;
        showError(
          'No GPS signal received. Move outdoors for better reception.'
        );
        // The status must reflect BOTH durable facts: GPS is missing (3D/AR
        // placement is degraded) AND the local load succeeded (the map shows
        // the points).
        updateStatus(
          `Recording: ${runtime.currentSessionName} | GPS unavailable | ${loadedSummary}`
        );
        return;
      }

      refPointVisualizer.setZeroRef(zeroRef);

      updateStatus(
        `Recording: ${runtime.currentSessionName} | ${loadedSummary}`
      );
    } catch (err) {
      log.error('Failed to load prior reference points:', err);
    }
  }

  // --- Handlers ---

  /**
   * Creates the recording's folder, then lists the recording the moment the
   * folder exists: a crash while recording, or in the first part of Stop,
   * must still leave it offered on the setup screen. False (shown) when the
   * folder could not be created.
   */
  async function openRecordingFolder(
    scenarioName: string,
    sessionName: string,
    recordedAt: number
  ): Promise<boolean> {
    try {
      await startStorageSession(scenarioName);
    } catch (err) {
      log.error('Failed to start storage session:', err);
      showError('Failed to create session folder. Check folder permissions.');
      return false;
    }
    // Keep this origin's storage when the disk runs low: the browser copy
    // is the recording until its zip is complete.
    void requestPersistentStorage(globalThis.navigator?.storage);
    const picked = getSaveFileHandle();
    await noteRecordingNotDelivered({
      sessionName,
      scenarioName,
      recordedAt,
      ...(picked ? { fileName: picked.name } : {}),
    });
    // Not awaited: IndexedDB can stall, and the kept handle only saves a
    // later pick (`remember` never rejects).
    if (picked) {
      void pickedZipHandles.remember(
        sessionLockKey({ scenarioName, sessionName }),
        picked
      );
    }
    return true;
  }

  /**
   * The kept zip of the recording the summary shows, or null (shown as a
   * toast, since the HUD status line sits under the summary) when it belongs
   * to another recording or is gone: a wrong file is never shared.
   */
  function keptZipFor(sessionName: string | null): SessionRuntime['keptZip'] {
    const kept = runtime.keptZip;
    if (kept && kept.sessionName === sessionName) return kept;
    showToast('The zip is no longer available - see logs.', {
      severity: 'error',
      duration: TOAST_DURATION_ERROR,
    });
    log.error(
      `No kept zip for ${sessionName ?? '(none)'}; kept one is for ${kept?.sessionName ?? '(none)'}`
    );
    return null;
  }

  async function handleStartRecording(): Promise<void> {
    if (startInProgress) {
      log.info(
        'Start recording already in progress, ignoring duplicate request'
      );
      return;
    }
    startInProgress = true;
    // The session log opens first, so it holds the whole start.
    runtime.logCollector?.close();
    runtime.logCollector = createSessionLogCollector();
    log.info('Start recording');
    let started = false;
    try {
      started = await startRecording();
    } finally {
      if (!started) abandonFailedStart();
      startInProgress = false;
    }
  }

  /**
   * A start that failed (no folder, or a step that threw) leaves no session
   * log and no perf timer behind, so the collector stops growing and the
   * timer stops writing perf samples. The sensor watches are left as they
   * are: main runs the GPS watch before any recording, as a warm-up.
   */
  function abandonFailedStart(): void {
    runtime.perfSamples?.finish();
    runtime.perfSamples = null;
    runtime.revisitNotes?.finish();
    runtime.revisitNotes = null;
    runtime.logCollector?.close();
    runtime.logCollector = null;
  }

  /** The start after the session log opened; false when it stopped early. */
  async function startRecording(): Promise<boolean> {
    resetCoordinatorState();
    gpsEventVisualizer.clearAll();
    // clearAll() resets the shared visualizer to its pristine VISIBLE state (so a
    // prior live opt-out can't leak into replay). This clearAll runs AFTER
    // Enter-AR already applied the operator's `visualization.gpsAlignmentMarkers`
    // opt-out via setVisible(), so without re-asserting it here the markers spawned
    // by the live store-subscriber during recording reappear despite the toggle
    // being off (regression 2026-06-18). Re-apply the current option now.
    gpsEventVisualizer.setVisible(
      deps.getRecordingOptions().visualization.gpsAlignmentMarkers
    );

    // Cleanup previous store subscription if any
    if (runtime.unsubscribeStore) {
      runtime.unsubscribeStore();
      runtime.unsubscribeStore = null;
    }

    // The new recording starts on a reset store: every slice outside the
    // recorder's keep-list (`RECORDER_KEEP_ON_RESET`) goes back to its
    // initial state, as in a fresh store, and the views attach again
    // (`followRecordings`). The kept slices carry the dropdown's scenario
    // and the screen. Tracking starts at `initializing`, as in a fresh
    // store, and the WebXR session keeps feeding this same store.
    const store = deps.getStore();
    store.dispatch(resetSlamAppState());
    const scenarioName =
      store.getState().scenario.currentScenarioName || FALLBACK_SCENARIO;

    // Generate session name from timestamp
    const now = new Date();
    runtime.currentSessionName = `recording-${formatTimestamp(now)}`;

    // Initialize storage session BEFORE subscribing to store updates
    if (
      !(await openRecordingFolder(
        scenarioName,
        runtime.currentSessionName,
        now.getTime()
      ))
    ) {
      return false;
    }

    // Subscribe to state updates AFTER storage is successfully initialized.
    // Use a late-binding proxy so the map overlay created lazily (on button
    // click) is picked up by the subscriber — same pattern as replay mode.
    const mapOverlayProxy = {
      setGpsPosition(lat: number, lon: number): void {
        deps.getMapOverlay()?.setGpsPosition(lat, lon);
      },
      render(data: MapData): void {
        deps.getMapOverlay()?.render(data);
      },
      // No overlay yet, or a hidden one: the subscribers skip the map
      // rebuild; main calls refreshMap() when it shows the map.
      isVisible(): boolean {
        return deps.getMapOverlay()?.isVisible() ?? false;
      },
    };
    runtime.unsubscribeStore = wireStoreSubscribers(store, {
      applyAlignmentMatrix: deps.applyAlignmentMatrix,
      gpsEventVisualizer,
      mapOverlay: mapOverlayProxy,
      onNewGpsLatLng: deps.onNewGpsLatLng,
    });
    // The ref-point VIEW subscribers (3D spheres + live-map markers) are
    // not wired here: they are AR-scoped and attach again at each new
    // recording (ui/ref-point-view-wiring.ts).

    // Initialize failure trackers
    runtime.writeFailureTracker = createWriteFailureTracker({
      onWarning: showError,
    });
    runtime.captureFailureTracker = createCaptureFailureTracker({
      onWarning: showError,
    });

    // Read session notes from UI
    const notes = deps.getSessionNotes();
    const recordingOptions = deps.getRecordingOptions();

    // Dispatch session start
    store.dispatch(
      startSession({
        // The recorder's scenario name rides along in the framework's opaque
        // `contextTag` slot (renamed from `scenarioName` on 2026-06-21).
        contextTag: scenarioName,
        sessionName: runtime.currentSessionName,
        startTime: now.getTime(),
        deviceInfo: navigator.userAgent,
        ...(notes && { notes }),
        recordingOptions,
      })
    );

    // The diagnostics notes start with the session: the device-info note
    // once, the perf samples' first window covering the first seconds. A
    // failure costs that note or the samples only.
    const dispatchNote = (note: DiagnosticNote): void => {
      store.dispatch(recordDiagnostic(note));
    };
    try {
      deps.recordDeviceInfo(dispatchNote);
    } catch (err) {
      log.warn('Device info unavailable for this recording:', err);
    }
    runtime.perfSamples?.finish();
    try {
      runtime.perfSamples = deps.startPerfSamples(dispatchNote);
    } catch (err) {
      runtime.perfSamples = null;
      log.warn('Perf samples unavailable for this recording:', err);
    }
    runtime.revisitNotes?.finish();
    try {
      runtime.revisitNotes =
        deps.startRevisitNotes?.(dispatchNote, (applyMs) =>
          runtime.perfSamples?.revisitSwitch(applyMs)
        ) ?? null;
    } catch (err) {
      runtime.revisitNotes = null;
      log.warn('Revisit notes unavailable for this recording:', err);
    }

    // Load and visualize prior reference points from this scenario
    loadPriorReferencePoints().catch((err) => {
      log.error('Unhandled error loading prior ref points:', err);
    });

    // Start GPS watch with position handler
    const gpsHandler = createGpsPositionHandler({
      store,
      getArPose: getCurrentArPose,
    });
    const gpsErrorHandler = createGpsErrorHandler(
      deps.quietGps
        ? (message) => log.warn('GPS (not shown):', message)
        : showError
    );
    const watchGps = deps.quietGps ? startGpsWatchUnasked : startGpsWatch;
    void watchGps((position) => {
      // The fix's own time against the capture clock at its arrival.
      runtime.perfSamples?.gpsFix(
        position.timestamp,
        performance.timeOrigin + performance.now()
      );
      gpsHandler(position);
    }, gpsErrorHandler);

    // Start orientation watch
    startOrientationWatch(updateDeviceOrientation);

    // Start the AbsoluteOrientationSensor capture (Phase 1 — independent north
    // reference). Passive instrumentation: on-when-available, clean no-op off
    // Chrome Android. The HUD row shows the live magnetic heading so a field
    // tester can confirm capture is live and cross-check it against the v3 demo.
    void startAbsoluteOrientationWatch(setAbsCompassStatus);
    startAbsCompassHudUpdates();

    // Start periodic image/depth capture (if enabled). Forward the *whole*
    // validated options section (minus the recorder-only `enabled` gate) as a
    // single config object, so a newly-added tunable reaches the sampler
    // without editing this seam. Re-listing fields here is the field-drop
    // hazard that left `resolutionDivisor` bolted on and the depth knobs dead.
    if (recordingOptions.images.enabled) {
      const { enabled: _imagesEnabled, ...imageConfig } =
        recordingOptions.images;
      // Off-thread blur/blackness gate (opt-in). Spawn the worker-backed
      // analyzer ONLY when enabled — a disabled session never creates a worker —
      // and inject it BEFORE startImageCapture (the manager reads the analyzer
      // when constructed). Always (re)set the analyzer so a previous recording's
      // worker can't leak into this one.
      if (imageConfig.qualityFilter.enabled) {
        try {
          // A client can still be live here only when a start races/skips the
          // stop (performStop disposes on the normal flow) — dispose it so the
          // previous recording's Worker can't leak, matching this block's
          // stated contract.
          runtime.imageQualityClient?.dispose();
          const client = createImageQualityAnalyzer(imageConfig.qualityFilter);
          runtime.imageQualityClient = client;
          // Each verdict also counts into the perf sample's rejections.
          deps.setImageQualityAnalyzer(async (frame) => {
            const verdict = await client.analyze(frame);
            runtime.perfSamples?.qualityVerdict(verdict);
            return verdict;
          });
          log.info('Image-quality gate enabled (off-thread blur/blackness)');
        } catch (err) {
          // The worker is constructed synchronously; on a locked-down
          // deployment (e.g. CSP `worker-src`) `new Worker` can throw. The gate
          // is optional and fail-open everywhere, so disable it and keep
          // recording rather than aborting a session whose GPS/orientation
          // watches are already running.
          runtime.imageQualityClient = null;
          deps.setImageQualityAnalyzer(null);
          log.warn(
            'Image-quality gate unavailable (worker init failed) — recording without it',
            err
          );
        }
      } else {
        deps.setImageQualityAnalyzer(null);
      }
      startImageCapture(imageConfig);
      log.info(
        `Image capture started (interval: ${imageConfig.intervalMs}ms, quality: ${imageConfig.quality}, resolutionDivisor: ${imageConfig.resolutionDivisor})`
      );
    } else {
      log.info('Image capture disabled by user settings');
    }

    if (recordingOptions.depth.enabled) {
      const { enabled: _depthEnabled, ...depthConfig } = recordingOptions.depth;
      startDepthCapture(depthConfig);
      log.info(
        `Depth sampling started (interval: ${depthConfig.intervalMs}ms, grid: ${depthConfig.gridSize}×${depthConfig.gridSize})`
      );
    } else {
      log.info('Depth sampling disabled by user settings');
    }

    // Start external ZIP sync if user has chosen a save location
    const saveFileHandle = getSaveFileHandle();
    if (saveFileHandle) {
      runtime.syncManager = createSyncManager(
        async () => {
          await syncScenarioSessionToExternalZip(
            saveFileHandle,
            scenarioName,
            runtime.currentSessionName,
            {
              contributors: buildZipContributors(runtime, deps),
            }
          );
        },
        {
          onStatusChange: (status) => {
            log.debug('Sync status changed:', status);
            updateSyncStatus(status);
          },
        }
      );
      runtime.syncManager.start();
      log.info('External ZIP sync started');
    } else {
      log.debug('No external save location - OPFS-only storage');
    }

    // Warn on accidental tab close during recording
    enableBeforeUnloadWarning();

    // Push recording screen state for back-button navigation
    pushScreenState('recording');

    // Update UI to RECORDING state
    showRecordingControls();
    updateStatus(`Recording: ${runtime.currentSessionName}`);
    return true;
  }

  /**
   * Re-entrancy-guarded entry point for stopping a recording.
   *
   * The teardown awaits a final external sync that can take many seconds for
   * large sessions. Without a guard, a second Stop tap during that window ran
   * the whole teardown concurrently and stopped + nulled the shared
   * `runtime.syncManager` out from under the first call, which then threw
   * "Cannot read properties of null (reading 'stop')" (Sentry issue
   * 7319627943). The guard makes the second call wait for the first and get
   * its outcome (a system session end during a user Stop must not report
   * "saved" before that Stop knows what is missing); `setStopButtonBusy`
   * additionally disables the button so the double-tap cannot be issued.
   */
  function handleStopRecording(): Promise<readonly string[]> {
    if (stopInFlight) {
      log.info('Stop recording already in progress, joining it');
      return stopInFlight;
    }
    setStopButtonBusy(true);
    // The guard is in place before any of runStop runs: its synchronous
    // start dispatches, and a listener re-entering Stop from there must
    // join this one. Clear only our own guard: reset() may have dropped it
    // and a newer Stop installed its own before this one settled.
    const p: Promise<readonly string[]> = Promise.resolve()
      .then(runStop)
      .finally(() => {
        if (stopInFlight === p) stopInFlight = null;
      });
    stopInFlight = p;
    return p;
  }

  async function runStop(): Promise<readonly string[]> {
    try {
      const errors = await performStop(runtime, deps);
      // The summary is on screen; the zip packs in the background and
      // reports through the store.
      launchPackaging();
      return errors;
    } catch (err) {
      // performStop guards its slow I/O (metadata write, final sync, ZIP export)
      // individually, but its tail (end-session dispatch, summary build/render)
      // is unguarded and runs *before* hideRecordingControls(). If it throws,
      // the recording controls stay on screen with the Stop button stuck busy
      // + "Stopping…" — a bricked UI. Restore the button to idle so the user can
      // retry, then re-throw so the failure is still reported (Sentry).
      deps.getStore().dispatch(stopReset());
      setStopButtonBusy(false);
      throw err;
    }
  }

  async function handleBackDuringRecording(): Promise<void> {
    if (backDuringRecordingInProgress) {
      log.info('Back during recording already in progress, ignoring');
      pushScreenState('recording');
      return;
    }

    backDuringRecordingInProgress = true;
    try {
      const confirmed = await showConfirmDialog({
        message: 'Stop recording and go back?',
        confirmLabel: 'Stop recording',
        cancelLabel: 'Keep recording',
      });

      if (confirmed) {
        log.info('User confirmed stop recording via back button');
        await handleStopRecording();
      } else {
        log.info('User cancelled back during recording — re-pushing state');
        pushScreenState('recording');
      }
    } catch (err) {
      log.error('Error in handleBackDuringRecording:', err);
      pushScreenState('recording');
    } finally {
      backDuringRecordingInProgress = false;
    }
  }

  async function handleSharePressed(): Promise<void> {
    const state = selectSessionExport(deps.getStore().getState());
    if (state.packaging === 'failed') {
      if (packagingJob) return;
      log.info('Retrying the packaging of the recording');
      launchPackaging();
      return;
    }
    if (state.packaging !== 'ready') return;
    // The zip on the disk is being written, and Share says so itself.
    if (selectSavingPositions(deps.getStore().getState())) return;
    // Before the share and without an await, which needs the tap.
    runtime.photoPositions?.end();
    const kept = keptZipFor(state.sessionName);
    if (!kept) return;
    // A zip that left the page lifts the leave warning; the recording
    // stays listed with its browser copy (a share proves nothing about the
    // zip that arrived).
    if (await shareSessionZip(kept.blob, state.zipFilename ?? 'session.zip')) {
      deps.getStore().dispatch(zipShared(kept.sessionName));
      recordingDelivered();
    }
  }

  function keptZipOf(sessionName: string | null): Blob | null {
    const kept = runtime.keptZip;
    return kept?.sessionName === sessionName ? kept.blob : null;
  }

  async function endPhotoPositions(): Promise<void> {
    const job = runtime.photoPositions;
    if (job === null) return;
    job.end();
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([
      job.settled,
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, POSITIONS_END_MS);
      }),
    ]);
    clearTimeout(timer);
  }

  // --- Lifecycle ---

  /**
   * The START-OVER teardown. Its only production caller is `main.ts`'s
   * `resetForNewRecording()`, which is reached exclusively from the SUMMARY
   * screen ("New recording", or Back from the summary) — i.e. always after
   * `performStop()` has already run, and never while a zip is being built
   * (main refuses to leave the summary then).
   *
   * It lifts the `beforeunload` warning: Stop leaves it on until the zip is
   * ready, so after a FAILED packaging it is still on here, and the user has
   * just confirmed leaving. The recording itself stays in OPFS and on the
   * recovery list unless a verified write to the picked file released it.
   */
  function cleanupForNewRecording(): void {
    // Teardown parity with performStop: this path must also stop the
    // captures/watches/analyzer, not only the bookkeeping.
    stopLiveFeeds(runtime, deps);
    if (runtime.unsubscribeStore) {
      runtime.unsubscribeStore();
      runtime.unsubscribeStore = null;
    }

    if (runtime.writeFailureTracker) {
      runtime.writeFailureTracker.reset();
      runtime.writeFailureTracker = null;
    }
    if (runtime.captureFailureTracker) {
      runtime.captureFailureTracker.reset();
      runtime.captureFailureTracker = null;
    }

    if (runtime.syncManager) {
      runtime.syncManager.stop();
      runtime.syncManager = null;
    }
    runtime.photoPositions?.end();
    runtime.photoPositions = null;
    runtime.keptZip = null;
    disableBeforeUnloadWarning();
    // Never carry a previous recording's verdicts into this one's summary:
    // a session with QR off writes no outcomes, so a stale list would be
    // shown as if it described the recording just finished.
    runtime.latestQrAnchorOutcomes = [];
    runtime.logCollector?.close();
    runtime.logCollector = null;

    runtime.currentSessionName = '';
  }

  function reset(): void {
    cleanupForNewRecording();
    backDuringRecordingInProgress = false;
    stopInFlight = null;
    packagingJob = null;
  }

  return {
    handleStartRecording,
    handleStopRecording,
    handleBackDuringRecording,
    handleSharePressed,
    keptZipOf,
    isStopInProgress: () => stopInFlight !== null,
    getCurrentSessionName: () => runtime.currentSessionName,
    getPerfSampleWindow: () => runtime.perfSamples,
    setCurrentSessionName: (name: string) => {
      runtime.currentSessionName = name;
    },
    recordWriteSuccess: () => runtime.writeFailureTracker?.recordSuccess(),
    recordWriteFailure: (err: unknown) =>
      runtime.writeFailureTracker?.recordFailure(err),
    recordCaptureSuccess: () => runtime.captureFailureTracker?.recordSuccess(),
    recordCaptureFailure: () => runtime.captureFailureTracker?.recordFailure(),
    refreshMap: () => runtime.unsubscribeStore?.refreshMap(),
    skipPhotoPositions: () => runtime.photoPositions?.skip(),
    endPhotoPositions,
    cleanupForNewRecording,
    reset,
  };
}
