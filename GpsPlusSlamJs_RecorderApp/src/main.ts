/**
 * GpsPlusSlamJs Recorder App - Main Entry Point
 *
 * This module initializes the WebXR AR session, Three.js renderer,
 * and wires up the UI controls for recording sessions.
 *
 * ARCHITECTURE NOTE: See docs/architecture-ar-gps-pose-separation.md
 * and docs/issue-library-integration.md
 * - Uses the GpsPlusSlamJs library for GPS/AR alignment
 * - GPS events trigger combined GPS+AR recordings
 * - AR pose is read at GPS moment (not recorded independently)
 */

import './monitor-start';
import { qrCodeId } from 'gps-plus-slam-app-framework/utils/qr-payload/qr-code-id';
import { qrStatusLine } from './qr/qr-status-line';
import { createQrHudState } from './qr/qr-hud-state';
import { setQrStatus } from './ui/hud-status-rows';

import {
  initUI,
  showError,
  updateStatus,
  updateArInfo,
  updateFrameCount,
  resetUIForNewRecording,
  hideSetupModal,
  showArReadyControls,
  showSetupModal,
  updateRefPointButtonLabel,
  setNewRefPointButtonVisible,
  updateRefPointHint,
  updateTrackingQuality,
  setStopButtonBusy,
} from './ui/hud';
import {
  initSessionSummary,
  hideSessionSummary,
  renderSessionExport,
} from './ui/session-summary';
import {
  SAVING_LABEL,
  summaryExitConfirmMessage,
  summaryExitDecision,
  wireSessionExportView,
} from './ui/session-export-view';
import { wireEndPage } from './ui/end-page';
import { selectSessionExport } from './state/session-export-slice';
import { wireUnfinishedSheet } from './ui/unfinished-sheet';
import {
  createUnfinishedSheetActions,
  type UnfinishedSheetActions,
} from './recording/unfinished-sheet-actions';
import { completeZip } from './recording/complete-zip';
import {
  bindRecordingActive,
  loadUnfinishedRecordings,
  openRecording,
  recallZipOnly,
  releaseRecordingFolder,
} from './recording/unfinished-recordings-app';
import { isRecordingActive } from './state/recording-active';
import { selectRecordingCounter } from './state/recording-counter';
import {
  selectStartBlock,
  selectUnfinishedSheet,
} from './state/unfinished-sheet-slice';
import { pickedZipHandles } from './storage/picked-zip-handles';
import { createColmapZipContributorFromSessionFolder } from './colmap/colmap-zip-contributor';
import { createRefPointsZipContributor } from './storage/ref-points-zip-contributor';
import { measureFolder } from './storage/session-folders';
import { requestPersistentStorage } from './storage/storage-space';
import { initLogPanel, showLogPanel } from './ui/log-panel';
import { countRecordingBytes } from './recording/recording-size-warning';
import { initToast, showToast, TOAST_DURATION_ERROR } from './ui/toast';
import { destroyConfirmDialog, showConfirmDialog } from './ui/confirm-dialog';
import {
  initAR,
  endARSession,
  getScene,
  getCamera,
  getArWorldGroup,
  getRenderer,
  type ArSessionCallbacks,
  type CapturedImage,
  type DepthSample,
  getDepthSampleCount,
} from 'gps-plus-slam-app-framework/ar/webxr-session';
import { startRelocalizationFeed } from 'gps-plus-slam-app-framework/ar/relocalization-feed';
import { createPerfSampleWindow } from './recording/perf-sample-window';
import {
  RECORDER_PERF_SOURCES,
  createBatteryReader,
  wirePerfSampleFrames,
} from './recording/perf-sample-sources';
import {
  prefetchUaCh,
  readLiveDeviceInfo,
  type UaChPrefetch,
} from './recording/device-info-note';
import { getBuildInfo } from 'gps-plus-slam-app-framework/utils/build-info';
import { sanitizedPageUrl } from 'gps-plus-slam-app-framework/storage/session-metadata-record';
import {
  earlierTagOr,
  repairSessionFolder,
} from 'gps-plus-slam-app-framework/storage/repair-session-folder';
import { registerSessionDisposer } from 'gps-plus-slam-app-framework/ar/session-disposers';
import {
  attachSunCheckToSession,
  createRecorderSunCheck,
} from './ar/recorder-sun-check';
import type { SunCheckUi } from './ar/sun-check-ui';
import { getXrErrorMessage } from 'gps-plus-slam-app-framework/ar/xr-error-handler';
import { applyChromiumProjectionLayerWorkaround } from 'gps-plus-slam-app-framework/ar/chromium-camera-access-workaround';
import {
  initStorage,
  resetForNewSession,
  clearRefPointsCacheForAllScenarios,
  getCurrentScenarioHandle,
} from './storage/scenario-storage';
import {
  resetForNewRecording as resetExternalForNewRecording,
  hasReadFolderPermission,
} from './storage/external-file-storage';
import { createScanHandOver } from './recording/scan-handover-app';
import { createEndPageActions } from './recording/end-page-actions';
import { createRecordingSessionHandlers } from './recording/recording-session-handlers';
import { createSystemSessionEndHandler } from './recording/system-session-end';
import {
  createFolderManager,
  type FolderManagerDeps,
} from './storage/folder-manager';

import {
  setImportedRefPointEntries,
  selectImportedKnownAnchors,
  selectImportedRefPointEntries,
  type RefPointEntry,
} from './state/ref-points-slice';

import {
  showRefPointPicker,
  createRefPointPickerHtml,
  isRefPointPickerVisible,
  cancelRefPointPicker,
} from './ui/ref-point-picker';
import {
  initNavigation,
  pushScreenState,
  replaceScreenState,
  leaveFor,
  getCurrentScreen,
} from './ui/navigation';
import { createLiveRecorderStore } from './state/live-recorder-store';
import { createMutableStorageBackend } from './storage/mutable-storage-backend';
import { ScenarioWrappingStorageBackend } from './storage/scenario-storage';
import {
  add2dImage,
  resetSlamAppState,
} from 'gps-plus-slam-app-framework/state';
import { recordDepthSample } from 'gps-plus-slam-app-framework/state/recording-slice';
import {
  startGpsWatch,
  stopGpsWatch,
  requestOrientationPermission,
} from 'gps-plus-slam-app-framework/sensors/gps';
import {
  checkAllPermissions,
  requestAllPermissions,
  subscribePermissionChanges,
} from 'gps-plus-slam-app-framework/sensors/permission-checker';

import type { LatLong } from 'gps-plus-slam-app-framework/core';
import { odometryTrackingRestarted } from 'gps-plus-slam-app-framework/core';
import { debugUiEnabledFromSearch } from 'gps-plus-slam-app-framework/utils/debug-flag';
import { createDebugWheel, type DebugWheel } from './ui/hud-debug-wheel';
import {
  HUD_MENU_KEEP_OUT_IDS,
  createHudOverflowMenu,
  type HudOverflowMenu,
} from './ui/hud-overflow-menu';
import { createArSessionScope } from './utils/ar-session-scope';
import { createArSessionResources } from './ar/ar-session-resources';
import { wireArScene } from './ar/wire-ar-scene';
import { createArFrameTick } from './ar/create-ar-frame-tick';
import { registerXrFrameUpdate } from 'gps-plus-slam-app-framework/ar/xr-frame-loop';
import { wireMeasuring, type Measuring } from './measuring/wire-measuring';
import { createNwSurveyPointSource } from './survey-points/alkis-wfs-source';
import {
  endPositionsWithPage,
  photoPositionsStarter,
} from './recording/photo-positions-app';
import {
  photoPositionsAwaited,
  selectSavingPositions,
} from './state/photo-positions-slice';
import { wirePhotoPositionsLine } from './ui/photo-positions-line';
import { surveyPointsEnabledFromSearch } from './survey-points/survey-points-flag';
import { mountSurveyPointsNote } from './ui/survey-points-note';
import { subscribeHudToTrackingQuality } from './ui/hud-tracking-quality-subscriber';
import { gpsEventVisualizer } from 'gps-plus-slam-app-framework/visualization/gps-event-markers';
import { LeafletMapOverlay } from 'gps-plus-slam-app-framework/visualization/leaflet-map-overlay';
import { SESSION_IMAGES_DIR } from 'gps-plus-slam-app-framework/storage/file-system-utils';

import { initReplayUI } from './ui/replay-ui';
import { createOlderRecordings } from './ui/older-recordings';
import { mountStart } from './ui/start-screen-mount';
import {
  REPLAY_LOADING_HINT,
  UNFINISHED_CHECKING_HINT,
  UNFINISHED_HINT,
} from './ui/start-screen-model';
import { scenarioOf, type StartScreenActions } from './ui/start-screen';
import {
  arFailed,
  arOpened,
  arOpening,
  folderForgotten,
  nextRecordingPrepared,
  permissionQuestionFailed,
  permissionsAnswered,
  permissionsAsked,
  permissionsRead,
  replayLoading,
  replaySettled,
  scanGivenUp,
  scenariosFound,
  selectStartScreen,
  startPageClosed,
  startProblemShown,
  storageFailed,
  storageOpened,
} from './state/start-screen-slice';
import { createReplayHandlers } from './replay/replay-handlers';
import { createRefPointHandlers } from './ref-points/ref-point-handlers';
import { createLogger } from 'gps-plus-slam-app-framework/utils/logger';
import {
  loadRecordingOptions,
  type RecordingOptions,
} from './state/recording-options';
import { SPLAT_SCAN_SCENARIO } from 'gps-plus-slam-app-framework/storage/unfinished-scans';
import {
  SPLAT_SCAN_PERMISSIONS,
  splatScanFromSearch,
  splatScanOptions,
} from './state/splat-scan-options';
import {
  mountSplatScanSurface,
  type SplatScanSurface,
} from './ui/splat-scan-surface';
import { initSettingsModal } from './ui/settings-modal';
import { guardSlidersIn } from 'gps-plus-slam-app-framework/utils/slider-scroll-guard';

import { clearBrokenHandOvers } from 'gps-plus-slam-app-framework/storage/scan-handover';
import { scanFileHandles } from 'gps-plus-slam-app-framework/storage/scan-file-handles';
import { listFormatter } from 'gps-plus-slam-app-framework/utils/list-formatter';

const log = createLogger('Recorder');

/**
 * Handle write failure by showing a toast notification for real-time feedback.
 */
function handleWriteFailure(error: Error): void {
  log.warn('Write failure detected:', error.message);
  showToast('⚠️ Save failed - check folder permissions', {
    severity: 'error',
    duration: TOAST_DURATION_ERROR,
  });
}

// A scan for a splat (`?for=splat`): the same recorder with fixed options and
// another surface. Read once, like the other parameters.
const splatScan = splatScanFromSearch(window.location.search);
/** What Enter AR insists on; undefined for the usual, which has the location. */
const neededPermissions = splatScan ? SPLAT_SCAN_PERMISSIONS : undefined;
/** The Stop button's word; undefined for its usual one. */
const stopWord = splatScan ? 'Done' : undefined;
const debugUiWanted =
  !splatScan && debugUiEnabledFromSearch(window.location.search);
/** What that mode puts on the page; null in the normal recorder. */
let splatSurface: SplatScanSurface | null = null;

/** The options in force: the user's own, or those of a scan for a splat. */
function readRecordingOptions(): RecordingOptions {
  const own = loadRecordingOptions();
  return splatScan ? splatScanOptions(own) : own;
}

// Recording options loaded at module init so the store can read
// `compassDebug` for the alignment opt-ins. `main()` reloads it (harmless)
// before the rest of init.
let recordingOptions: RecordingOptions = readRecordingOptions();

/** The store's storage; the e2e harness mutes it (a recording without AR). */
const liveStorage = createMutableStorageBackend(
  new ScenarioWrappingStorageBackend({
    onBytesWritten: (bytes) => countWrittenBytes(bytes),
  })
);

// The one live store, for every recording of this page. A new recording
// resets it (`resetSlamAppState`, keep-list in state/recorder-store.ts) and
// the views attach again on its recording counter (`followRecordings`).
// Replay runs on a store of its own and never touches this one.
const store = createLiveRecorderStore({
  onWriteFailure: handleWriteFailure,
  storageBackend: liveStorage,
  // The compass and revisit alignment opt-ins are read when a recording
  // applies them, so a settings change reaches the next recording. The
  // mapping (incl. the forward-the-weight-only-with-a-prior rule) lives in
  // `liveStoreOptions`; the store this builds is the one the tests build.
  readRecordingOptions: () => recordingOptions,
});
const countWrittenBytes = countRecordingBytes(store, (message) =>
  showToast(message, { duration: TOAST_DURATION_ERROR })
);
// A release never deletes the folder this page is recording into.
bindRecordingActive(() => isRecordingActive(store.getState(), false));

// The in-recording settings wheel (2026-09-02, `?debug=1` only). Mounted once
// at init; it follows the recordings itself, so each new recording
// re-applies what the tester touched. `null` for every ordinary user - the flag is the only
// surface change (see ui/hud-debug-wheel.ts.md).
let debugWheel: DebugWheel | null = null;
// The HUD's overflow menu, mounted once at init (its open state is
// transient UI, kept inside it).
let hudMenu: HudOverflowMenu | null = null;
/** The AR sun check, `?debug=1` only, like the wheel. */
let sunCheckUi: SunCheckUi | null = null;

// Whom to ask for official survey points: nobody, unless the page was opened
// with `?surveyPoints=1`. Read once; everything of the feature hangs on it,
// so without the parameter there is no request, no symbol and no note.
const surveyPointSources =
  !splatScan && surveyPointsEnabledFromSearch(window.location.search)
    ? [createNwSurveyPointSource()]
    : [];

function mountSurveyNote(): void {
  const hud = document.getElementById('hud');
  if (surveyPointSources.length === 0 || !hud) return;
  mountSurveyPointsNote({ store, hud, sources: surveyPointSources });
}

/** The measuring mode with its button and controls, mounted once at init;
 *  null on a page without the overlay root. */
let measuring: Measuring | null = null;

function mountMeasuring(): void {
  const app = document.getElementById('app');
  if (measuring || !app) return;
  const button = document.getElementById('btn-measure');
  try {
    measuring = wireMeasuring({ store, app, button });
  } catch (err) {
    log.warn('Measuring is not available; recording goes on without it:', err);
  }
}

/** Where nothing can be scanned: replay needs what the mode hides. */
function dropSplatSurface(): void {
  splatSurface?.remove();
  splatSurface = null;
}

/** Offers the scenarios found and starts with the first, unless one was
 *  chosen before the list came; a scan for a splat has one fixed scenario,
 *  chosen here because it offers none. */
function offerScenarios(scenarios: string[]): void {
  if (splatScan) {
    setCurrentScenarioName(SPLAT_SCAN_SCENARIO);
    return;
  }
  store.dispatch(scenariosFound(scenarios));
  const [first] = scenarios;
  if (first === undefined) return;
  if (store.getState().scenario.currentScenarioName !== '') return;
  // Reading its points must not hold the page up; it never rejects.
  void folderManager.handleScenarioChange(first);
}

/** An error in the HUD's status line, and in the start screen's hint while
 *  that is what the user sees. */
function tellError(message: string): void {
  showError(message);
  if (store.getState().routing.currentScreen === 'setup') {
    store.dispatch(startProblemShown(message));
  }
}

/** What a scan for a splat shows, following the store's recording; null in
 *  the normal recorder. */
function mountSplatSurface(): SplatScanSurface | null {
  const app = document.getElementById('app');
  if (!splatScan || !app) return null;
  // What a page that died left of a copy for the splat page. The normal
  // recorder never looks into that folder.
  void clearBrokenHandOvers(navigator);
  return mountSplatScanSurface({
    store,
    app,
    depthSamples: getDepthSampleCount,
    endScan: () => {
      recordingSessionHandlers.handleStopRecording().catch((err) => {
        log.error('Ending a scan without depth failed:', err);
        showError('The scan could not be saved. Tap Done to try again.');
      });
    },
  });
}

// Every AR-session-scoped resource registers its teardown here at its
// creation site (see utils/ar-session-scope.ts). Entering AR again and
// `resetMainState` both simply dispose the scope: teardown bookkeeping lives
// in the scope, written once per resource.
const arSessionScope = createArSessionScope();

// The resources that scope tears down, as one record instead of seven module
// `let`s. Everything about their shared lifecycle and the read-at-fire-time
// contract is documented in ar/ar-session-resources.ts; holding them together
// is what lets the wiring below live outside this file.
const arSessionResources = createArSessionResources();

/**
 * The QR HUD row's per-session state. It lives in its own module because it
 * MUST be cleared when an AR session starts: as three module-level values here
 * nothing reset them, so a second session opened showing the previous one's
 * code against a fresh accumulator.
 */
const qrHud = createQrHudState({ hashId: qrCodeId });

/**
 * Refresh the HUD's QR row. Called from the camera-frame callback, which is
 * the one place that ticks whether or not anything was detected — so the
 * "scanning, nothing yet" state is reachable, which is the state the recorder
 * used to show nothing at all for.
 */
function refreshQrStatus(): void {
  const feeder = arSessionResources.qrSightingFeeder;
  if (feeder === null) return;
  // The code with the most recent detection — NOT `codes().at(-1)`, which is
  // Map insertion order and names the wrong poster whenever two are in view.
  let newest: string | null = null;
  let newestAt = -Infinity;
  for (const text of feeder.accumulator.codes()) {
    const at = feeder.accumulator
      .sightingsIncludingOpen(text)
      .at(-1)?.lastTimestamp;
    if (at !== undefined && at > newestAt) {
      newestAt = at;
      newest = text;
    }
  }
  if (newest !== null) qrHud.noteNewest(newest);
  setQrStatus(
    qrStatusLine({
      enabled: true,
      accumulator: feeder.accumulator,
      ...qrHud.snapshot(),
    })
  );
}

// Off-thread image-quality analyzer for the CURRENT recording (null between
// recordings / when the gate is off). Recordings start and stop WITHIN one AR
// session, so the per-recording Worker cannot be passed to initAR directly —
// instead initAR gets a STABLE delegating wrapper (see handleEnterAR's
// `imageCapture.qualityAnalyzer`) and recording-session-handlers swaps this
// ref via its injected `setImageQualityAnalyzer` dep. Fail-open: while the
// ref is null the wrapper accepts every frame, matching the framework's
// no-analyzer path.
type ImageQualityAnalyzerFn = NonNullable<
  NonNullable<ArSessionCallbacks['imageCapture']>['qualityAnalyzer']
>;
let activeImageQualityAnalyzer: ImageQualityAnalyzerFn | null = null;

// The UA-CH model and platform version, read once at init (async) for the
// device-info note; null until it resolves.
let uaChPrefetch: UaChPrefetch = { read: () => null };

// Replay mode handlers — encapsulates all replay state and event handlers
// (Finding #7 decomposition: extracted from main.ts to replay/replay-handlers.ts)
const replayHandlers = createReplayHandlers();

// The exact photo positions after a recording, only with `?positions=exact`.
// Not for a scan for a splat: the splat page calculates them itself.
const startPhotoPositions = splatScan
  ? undefined
  : photoPositionsStarter(window.location.search);

// The finished zip's way to the splat page: at once after a scan for a splat,
// else when the person asks for it on the page after the recording.
const scanHandOver = createScanHandOver({
  nav: navigator,
  files: scanFileHandles(),
  getStore: () => store,
  atOnce: splatScan,
});

// Recording session handlers — encapsulates start/stop recording lifecycle
// (Finding #7 decomposition Step 3: extracted from main.ts to recording/recording-session-handlers.ts)
const recordingSessionHandlers = createRecordingSessionHandlers({
  getStore: () => store,
  // The per-recording quality-gate Worker analyzer: stored in main's
  // `activeImageQualityAnalyzer` ref, which the stable wrapper passed to
  // initAR (`imageCapture.qualityAnalyzer`) delegates to.
  setImageQualityAnalyzer: (analyzer) => {
    activeImageQualityAnalyzer = analyzer;
  },
  recordDeviceInfo: (dispatchNote) => {
    dispatchNote(
      readLiveDeviceInfo({
        renderer: getRenderer(),
        uaCh: uaChPrefetch,
        getBuildInfo,
        nowEpochMs: () => Date.now(),
      })
    );
  },
  startPerfSamples: (dispatchNote) =>
    createPerfSampleWindow({
      dispatchNote,
      nowEpochMs: () => Date.now(),
      sources: {
        ...RECORDER_PERF_SOURCES,
        readBattery: createBatteryReader(
          globalThis.navigator as Parameters<typeof createBatteryReader>[0]
        ),
      },
    }),
  // The AR session's revisit correction, when it runs (Enter AR comes
  // before Start, so it is there by now).
  startRevisitNotes: (dispatchNote, onSwitchApplied) =>
    arSessionResources.revisitCorrection?.startRecording(
      dispatchNote,
      onSwitchApplied
    ) ?? null,
  getRecordingOptions: () => recordingOptions,
  quietGps: splatScan,
  getMapOverlay: () => arSessionResources.mapOverlay,
  getQrSightingFeeder: () => arSessionResources.qrSightingFeeder,
  getSessionNotes,
  waitForZeroReference,
  loadAndDisplayRefPoints: (handle) =>
    folderManager.loadAndDisplayRefPoints(handle),
  collectTrackerErrors,
  applyAlignmentMatrix: (matrix: readonly number[]) =>
    arSessionResources.alignmentLerper?.setTarget(matrix),
  endArSession: () => endARSession(),
  ...(startPhotoPositions === undefined ? {} : { startPhotoPositions }),
  handOverScan: scanHandOver.offer,
  onNewGpsLatLng: (lat: number, lng: number) => {
    const nearby = refPointHandlers.checkNearbyRefPoint(lat, lng);
    updateRefPointButtonLabel(nearby?.displayName);
    setNewRefPointButtonVisible(nearby?.isNeighborCell ?? false);
    // D3: inline confirmation hint so the name relabel reads as "you're at X".
    updateRefPointHint(nearby);
  },
});

// The ways on from the page after a recording: its 3D view, and the splat.
const endPageActions = createEndPageActions({
  getStore: () => store,
  replay: replayHandlers,
  scanHandOver,
  keptZipOf: (sessionName) => recordingSessionHandlers.keptZipOf(sessionName),
  clearArScene: () => {
    arSessionScope.dispose();
    gpsEventVisualizer.clearAll();
  },
  pushReplay: () => pushScreenState('replay'),
  showWayBack: (shown) =>
    document
      .getElementById('btn-replay-back')
      ?.classList.toggle('hidden', !shown),
  updateStatus,
  leaveFor,
});

// Ref-point handlers — encapsulates all ref-point state and event handlers
// (Finding #7 decomposition Step 2: extracted from main.ts to ref-points/ref-point-handlers.ts)
const refPointHandlers = createRefPointHandlers({
  getStore: () => store,
  getCurrentSessionName: () => recordingSessionHandlers.getCurrentSessionName(),
  isStopInProgress: () => recordingSessionHandlers.isStopInProgress(),
});

// The recordings of the opened folder, for the start screen's list and map.
const olderRecordings = createOlderRecordings(() => store);

// Folder manager — encapsulates folder selection, save location, scenario management
// (Finding #7 decomposition Step 4: extracted from main.ts to storage/folder-manager.ts)
const folderManager = createFolderManager({
  getStore: () => store,
  readRecordings: (folder) => olderRecordings.read(folder),
  showError: tellError,
  updateStatus,
  onIndexingSettled: (outcome) => handleRefPointIndexingSettled(outcome),
});

/**
 * The end of the pass that reads reference points out of an opened folder,
 * as a toast: the pass never holds Open AR, so the user may be in AR by then
 * and not see the start screen, which says it too. A pass that found nothing
 * new, or that another folder replaced, stays quiet.
 *
 * Exported for testing.
 */
export function handleRefPointIndexingSettled(
  outcome: Parameters<NonNullable<FolderManagerDeps['onIndexingSettled']>>[0]
): void {
  if (outcome.status === 'success') {
    if (outcome.refPointsWritten > 0) {
      const points = `${outcome.refPointsWritten} reference point${outcome.refPointsWritten === 1 ? '' : 's'}`;
      const recordings = `${outcome.zipFilesTotal} recording${outcome.zipFilesTotal === 1 ? '' : 's'}`;
      showToast(`Recovered ${points} from ${recordings}`, {
        severity: 'info',
      });
    }
    return;
  }
  if (outcome.status === 'error') {
    showToast(`Reference point indexing failed: ${outcome.message}`, {
      severity: 'error',
      duration: TOAST_DURATION_ERROR,
    });
  }
}

// --- Exported for testing ---

/**
 * Get imported reference points from the V2 slice.
 * Returns one entry per sidecar-imported known anchor (timestamp === 0).
 * Exported for testing.
 */
export function getImportedRefPoints() {
  return selectImportedKnownAnchors(store.getState().refPoints);
}

/**
 * Replace the imported ref points (for testing).
 * Dispatches `setImportedRefPointEntries` into the V2 slice. Each input
 * becomes a `RefPointEntry` with `timestamp: 0` (sidecar marker).
 */
export function setImportedRefPointsForTesting(
  refPoints: ReadonlyArray<{
    id: string;
    name?: string;
    lat: number;
    lon: number;
    alt?: number;
    sourceZipName?: string;
  }>
): void {
  const entries: RefPointEntry[] = refPoints.map((rp) => ({
    id: rp.id,
    timestamp: 0,
    name: rp.name,
    rawGpsPoint: {
      id: `imported-${rp.id}`,
      latitude: rp.lat,
      longitude: rp.lon,
      ...(rp.alt !== undefined ? { altitude: rp.alt } : {}),
      timestamp: 0,
    },
  }));
  store.dispatch(setImportedRefPointEntries(entries));
}

/**
 * Get the current scenario name.
 * Exported for testing purposes.
 */
export function getCurrentScenarioName(): string {
  return folderManager.getCurrentScenarioName();
}

/**
 * Set the current scenario name.
 * Called when user selects a scenario from the dropdown.
 */
export function setCurrentScenarioName(name: string): void {
  folderManager.setCurrentScenarioName(name);
}

/**
 * Wire the relocalization feed: each XR frame's raw viewer pose goes to the
 * framework feed, which records an ARCore relocalization (a platform frame
 * switch) as one raw `arSpaceCorrection/relocalizationObserved` action in
 * the CURRENT store, so the recording carries it and replays can correct
 * content and captures across it. Before the dispatch the QR sighting fold
 * closes its burst (the frame moved under the stored QR poses). The feed
 * never throws into the frame loop and switches itself off on a fault.
 *
 * Returns the teardown, for registration in `arSessionScope`.
 */
function wireRelocalizationFeed(): () => void {
  const feed = startRelocalizationFeed({
    getStore: () => store,
    beforeDispatch: () =>
      arSessionResources.qrSightingFeeder?.noteFrameChange(),
  });
  arSessionResources.relocalizationFeed = feed;
  return () => {
    feed.dispose();
    arSessionResources.relocalizationFeed = null;
  };
}

/**
 * Reset main module state.
 * Exported for testing purposes to ensure test isolation.
 *
 * Every AR-session-scoped resource (visualizers, subscriptions, frame-loop
 * handles) is torn down via `arSessionScope` — each resource registered its
 * disposer at its creation site, and the scope unwinds them in reverse
 * creation order. Only app-lifetime state is reset explicitly below.
 */
export function resetMainState(): void {
  arSessionScope.dispose();
  recordingSessionHandlers.reset();
  refPointHandlers.reset();
  destroyConfirmDialog();
  folderManager.reset();
  replayHandlers.reset();
  olderRecordings.stop();
  olderRecordings.resume();
  refusedStartReload = null;
  summaryLeave = null;
}

/**
 * Set cached OPFS scenarios (for testing purposes).
 * Allows tests to simulate OPFS scenarios without re-initializing storage.
 */
export function setCachedOpfsScenariosForTesting(scenarios: string[]): void {
  folderManager.setCachedOpfsScenarios(scenarios);
}

/**
 * Load and display reference points (for testing purposes).
 * Delegates to folderManager.loadAndDisplayRefPoints.
 */
export function loadAndDisplayRefPoints(
  handle: FileSystemDirectoryHandle
): Promise<{ refPointCount: number; observationCount: number }> {
  return folderManager.loadAndDisplayRefPoints(handle);
}

/**
 * Clear the cached ref-point definitions across all OPFS scenarios so that
 * the next scenario load re-imports them from the read folder's *.zip
 * recordings. If a scenario is currently selected, immediately reload its
 * ref points so the user sees the freshly imported state without leaving
 * the start screen.
 *
 * Wired to the "Clear Reference Point Cache" button in the settings modal
 * (confirm dialog handled by settings-modal.ts).
 */
export async function handleClearRefPointCache(): Promise<void> {
  try {
    const result = await clearRefPointsCacheForAllScenarios();

    // If a scenario is already selected, force a re-import so the visualizers
    // and the H3 cache reflect the cleared state immediately.
    const currentHandle = getCurrentScenarioHandle();
    if (currentHandle) {
      try {
        await folderManager.loadAndDisplayRefPoints(currentHandle);
      } catch (err) {
        log.warn('Re-import after cache clear failed:', err);
        // Re-import failed — clear in-memory imported ref points so proximity
        // checks don't keep referring to stale entries from before the cache
        // was cleared.
        store.dispatch(setImportedRefPointEntries([]));
      }
    } else {
      // No active scenario — clear in-memory imported ref points so any
      // proximity checks don't keep referring to stale entries.
      store.dispatch(setImportedRefPointEntries([]));
    }

    const cleared = result.scenariosCleared;
    const errs = result.errors.length;
    const message =
      errs > 0
        ? `⚠️ Cleared ref-point cache for ${cleared} scenario${cleared === 1 ? '' : 's'} (${errs} failed)`
        : cleared === 0
          ? 'No cached ref points to clear'
          : `✅ Cleared ref-point cache for ${cleared} scenario${cleared === 1 ? '' : 's'}`;
    showToast(message);
    log.info(message, result);
  } catch (err) {
    log.error('Failed to clear ref-point cache:', err);
    showError('Failed to clear ref-point cache — see logs');
  }
}

/** The leave that runs, if any; true once the summary is left. */
let summaryLeave: Promise<boolean> | null = null;

/**
 * Leave the summary (New Recording, or Back). One leave at a time: a second
 * tap while the first one waits joins it, because a reset of its own would
 * come later, when the next AR session may be running. On Back the navigation
 * already moved to setup, so staying re-pushes the summary.
 */
async function leaveSummary(via: 'button' | 'back'): Promise<void> {
  summaryLeave ??= tryLeaveSummary().finally(() => {
    summaryLeave = null;
  });
  const left = await summaryLeave;
  if (!left && via === 'back') pushScreenState('summary');
}

/**
 * Not while the zip is being built: the summary stays and says why. After a
 * failed packaging, or with a zip that never left the device, only on
 * confirmation (the recording stays in OPFS and on the recovery list).
 */
async function tryLeaveSummary(): Promise<boolean> {
  const exported = selectSessionExport(store.getState());
  const saving = selectSavingPositions(store.getState());
  const decision = summaryExitDecision(exported, saving);
  if (decision === 'block') {
    showToast(
      saving
        ? SAVING_LABEL
        : 'Still packaging the recording - wait until Share is ready.'
    );
    return false;
  }
  if (decision === 'confirm') {
    const leave = await showConfirmDialog({
      message: summaryExitConfirmMessage(exported),
      confirmLabel: 'Leave',
      cancelLabel: 'Stay',
    });
    if (!leave) return false;
  }
  // The buttons say that they wait; the reset clears it, and so does a leave
  // that fails.
  store.dispatch(photoPositionsAwaited(true));
  try {
    await recordingSessionHandlers.endPhotoPositions();
    await resetForNewRecording();
  } finally {
    store.dispatch(photoPositionsAwaited(false));
  }
  return true;
}

/**
 * Soft reset for starting a new recording without a page reload.
 *
 * Preserves:
 * - Read folder handle (so user doesn't re-select the folder)
 * - Imported reference points (loaded from the read folder)
 * - Recording options (user settings from localStorage)
 * - OPFS root/scenarios directory handles (storage stays initialized)
 * - Logger subscribers and buffer
 *
 * Resets:
 * - AR/WebXR session (ended: the setup screen requires Enter AR again, and
 *   initAR() throws on a live session, so a preserved session would make the
 *   first Enter AR after the reset fail)
 * - Store (reset for the new session; the keep-list survives)
 * - Session/scenario names
 * - Sync manager, trackers, map overlay
 * - OPFS session-level handles (actions/frames dirs)
 * - External save file handle (new ZIP per session)
 * - HUD state (shows the start screen, without a place for the file)
 * - Session summary panel (hidden)
 *
 * Retains read permission on new recording.
 */
export async function resetForNewRecording(): Promise<void> {
  log.info('Soft reset: starting new recording...');

  // --- Clean up recording-level state ---
  recordingSessionHandlers.cleanupForNewRecording();
  scanHandOver.forget();

  // Clean up map overlay
  if (arSessionResources.mapOverlay) {
    arSessionResources.mapOverlay.dispose();
    arSessionResources.mapOverlay = null;
  }

  // End the WebXR session so the next Enter AR initializes cleanly (initAR
  // rejects while a session is live). Fires the framework session-end
  // callback with requestedByApp: true, which the system-session-end handler
  // deliberately ignores. Best-effort: a rejected end must not abort the
  // reset — endARSession() leaves the framework re-initialisable either way.
  try {
    await endARSession();
  } catch (err) {
    log.warn('Ending AR session during soft reset failed; continuing:', err);
  }

  // Reset recording-level counters
  gpsEventVisualizer.clearAll();

  // The reset store starts with no ref points: keep the imported ones to
  // carry over while the read folder stays granted. The finished session's
  // own marks go with the reset.
  const importedEntries = selectImportedRefPointEntries(
    store.getState().refPoints
  );

  // The store as a fresh one for the next session; the views attach again.
  store.dispatch(resetSlamAppState());

  // --- Reset storage (preserve OPFS root, clear session handles) ---
  resetForNewSession();
  resetExternalForNewRecording(); // clears save file handle, keeps read folder handle

  // --- Check if read folder permission is still valid ---
  const folderStillGranted = await hasReadFolderPermission();

  // --- Reset UI ---
  hideSessionSummary();
  resetUIForNewRecording();
  store.dispatch(nextRecordingPrepared());

  // Issue 7 Phase 2: Reset navigation state to setup screen
  replaceScreenState('setup');

  // If folder permission is still valid, carry the imported ref points into
  // the reset store
  if (folderStillGranted) {
    store.dispatch(setImportedRefPointEntries([...importedEntries]));
  } else {
    // No folder, or its permission is lost: its points go.
    store.dispatch(setImportedRefPointEntries([]));
    olderRecordings.stop();
    store.dispatch(folderForgotten());
  }
  olderRecordings.resume();

  // The scenario's own points lie in the browser's storage, with those the
  // recording that just ended added to them. Not waited for: a big folder is
  // read for a long time, and the next recording may start meanwhile.
  if (!splatScan) {
    void folderManager.handleScenarioChange(scenarioOf(store.getState()));
  }

  log.info(
    `Soft reset complete. Folder permission ${folderStillGranted ? 'retained' : 'lost'}.`
  );
}

/**
 * Get the map overlay instance.
 * Exported for testing purposes.
 */
export function getMapOverlay(): LeafletMapOverlay | null {
  return arSessionResources.mapOverlay;
}

/** The notes the next recording carries, as the start screen took them. */
export function getSessionNotes(): string {
  return selectStartScreen(store.getState()).notes.trim();
}

/**
 * Wait for zero reference to be set in the store.
 * Returns when gpsData.zero is available, or null if timeout.
 *
 * @param timeoutMs - Maximum time to wait in milliseconds (default 30s)
 * @returns The zero reference if set, or null if timeout
 */
export async function waitForZeroReference(
  timeoutMs: number = 30000
): Promise<LatLong | null> {
  // Check if already set
  const currentState = store.getState();
  if (currentState.gpsData?.zero) {
    return currentState.gpsData.zero;
  }

  return new Promise((resolve) => {
    let resolved = false;

    const unsubscribe = store.subscribe(() => {
      const state = store.getState();
      if (state.gpsData?.zero && !resolved) {
        resolved = true;
        clearTimeout(timeoutId);
        unsubscribe();
        resolve(state.gpsData.zero);
      }
    });

    // Timeout fallback
    const timeoutId = setTimeout(() => {
      if (!resolved) {
        resolved = true;
        unsubscribe();
        resolve(null);
      }
    }, timeoutMs);
  });
}

/**
 * Push a failure tracker's summary line. Read only: the stop flow clears the
 * trackers after the summary shows, so a Stop retried after a throw reads
 * the same counts.
 *
 * @param tracker - The tracker instance (or null if not initialized)
 * @param describe - Words the count for the summary (singular and plural)
 * @param errors - Array to push error messages into
 */
export function collectTrackerErrors(
  tracker: { getTotalFailureCount(): number } | null,
  describe: (count: number) => string,
  errors: string[]
): void {
  if (!tracker) {
    return;
  }
  // The total, not the consecutive count: a success after a failure must not
  // hide that an image is missing from the recording.
  const failureCount = tracker.getTotalFailureCount();
  if (failureCount > 0) {
    errors.push(describe(failureCount));
  }
}

// --- End testing exports ---

/** Mounts the HUD menu into the status pill; null without the pill. */
function mountHudMenu(): HudOverflowMenu | null {
  const pill = document.getElementById('hud-pill');
  const head = pill?.querySelector<HTMLElement>('.hud-pill-head');
  const info = document.getElementById('hud-info');
  const status = document.getElementById('status');
  if (!pill || !head || !info || !status) return null;
  return createHudOverflowMenu({
    pill,
    head,
    info,
    status,
    getDebugPanel: () => debugWheel,
    isRecording: () => store.getState().recording.isRecording,
    keepOut: () =>
      HUD_MENU_KEEP_OUT_IDS.flatMap((id) => {
        const el = document.getElementById(id);
        return el ? [el] : [];
      }),
    // The debug panel and the open menu never stack.
    onOpen: () => debugWheel?.setOpen(false),
  });
}

/** The sheet's roots in index.html; null on a page without them. */
function unfinishedSheetRoots() {
  const get = (id: string) => document.getElementById(id);
  const [sheet, scrim, dialog] = [
    'unfinished-sheet',
    'unfinished-scrim',
    'unfinished-dialog',
  ].map(get);
  if (!sheet || !scrim || !dialog) return null;
  return { sheet, scrim, dialog };
}

/** The unfinished-zips sheet's actions; the Start guard reloads the list
 *  through them. Null until the sheet is wired. */
let unfinishedSheetActions: UnfinishedSheetActions | null = null;

/** Wire the incomplete recordings to the store. */
function wireUnfinishedRecordingsSheet(): void {
  const actions = createUnfinishedSheetActions({
    getStore: () => store,
    load: loadUnfinishedRecordings,
    release: releaseRecordingFolder,
    complete: completeZip,
    openRecording,
    // A recording killed before Stop has no session.json; the zip gets
    // one rebuilt from the folder, written by this page's build.
    prepare: (session, ref) =>
      repairSessionFolder(session, {
        sessionName: ref.sessionName,
        environment: {
          userAgent: navigator.userAgent,
          pageUrl: sanitizedPageUrl(location.href),
          getBuildInfo,
        },
        chooseTag: earlierTagOr(ref.scenarioName),
        // Stop's session.json knows more than a rebuild; keep it.
        rebuild: 'when-missing',
      }),
    countFolder: measureFolder,
    // The scenario's refPoints and COLMAP sparse/ model derived from the
    // session's actions; qr/ and the in-memory session log come from the
    // picked zip's carry-over, or from what was kept of it, when available.
    contributors: (opened, ref) => [
      createRefPointsZipContributor(opened.scenario, ref.sessionName),
      createColmapZipContributorFromSessionFolder(
        opened.session,
        () => recordingOptions.occupancy.minConfidence
      ),
    ],
    recallZipOnly,
    recallHandle: (key) => pickedZipHandles.recall(key),
    estimate: async () => navigator.storage?.estimate?.(),
    win: window,
  });
  unfinishedSheetActions = actions;
  const roots = unfinishedSheetRoots();
  if (roots === null) return;
  wireUnfinishedSheet(store, roots, actions);
}

/**
 * The exact photo positions, when they are switched on: their line, and their
 * end with the page. The browser copy waits for them, and a page that goes
 * cannot use them.
 */
function wirePhotoPositions(): void {
  if (startPhotoPositions === undefined) return;
  wirePhotoPositionsLine(store, () =>
    recordingSessionHandlers.skipPhotoPositions()
  );
  endPositionsWithPage(window, () =>
    recordingSessionHandlers.endPhotoPositions()
  );
}

async function main(): Promise<void> {
  log.info('Initializing...');

  // Every slider on the page, the settings modal's and the ones built at
  // runtime (the HUD debug wheel): a vertical swipe that starts on one
  // scrolls instead of editing it.
  guardSlidersIn(document);

  // The device-info note's UA-CH values resolve async; start now so a
  // recording started a few seconds later has them.
  uaChPrefetch = prefetchUaCh(globalThis.navigator);

  // Load recording options from localStorage (before any other init)
  recordingOptions = readRecordingOptions();
  log.info('Recording options loaded:', recordingOptions);

  // Apply Chromium camera-access tab-crash workaround if opted in. Must run
  // before any WebXR session is created. Three.js reads the relevant
  // prototype members lazily when the first session starts, so doing this at
  // bootstrap (before initAR) is sufficient.
  if (
    recordingOptions.arCrashIsolation.applyChromiumProjectionLayerWorkaround
  ) {
    const workaroundResult = applyChromiumProjectionLayerWorkaround();
    log.info('Applied Chromium projection-layer workaround:', workaroundResult);
  }

  // Initialize settings modal with callback to update options
  // This must happen early so settings button works even if WebXR fails
  initSettingsModal(
    (newOptions) => {
      recordingOptions = newOptions;
      log.info('Recording options updated:', recordingOptions);
    },
    () => handleClearRefPointCache(),
    () => store.dispatch(startPageClosed())
  );
  mountStartScreen();

  // Initialize ref point picker modal content BEFORE WebXR check
  // This allows E2E tests to work even without WebXR support
  const pickerModal = document.getElementById('ref-point-picker-modal');
  if (pickerModal) {
    pickerModal.innerHTML = createRefPointPickerHtml();
  }

  // Register browser back-button handler for modals + screens (Issue 7 Phase 1+2)
  // - Modal: back while ref-point picker is open → cancel picker
  // - AR: back from AR_READY → return to setup
  // - Recording: back is consumed (prevented) to avoid data loss
  // - Summary: back → soft reset to setup
  initNavigation(
    {
      onCloseModal: () => {
        if (isRefPointPickerVisible()) {
          cancelRefPointPicker();
        }
      },
      onBackToSetup: () => {
        showStartScreenAgain();
        log.info('Back from AR — returned to setup');
      },
      onBackFromSummary: () => {
        log.info('Back from summary — triggering soft reset');
        void leaveSummary('back');
      },
      onBackDuringRecording: () => {
        void recordingSessionHandlers.handleBackDuringRecording();
      },
      onBackFromReplay: () => endPageActions.backFrom3d(),
    },
    // A getter, as navigation takes it; the store is the one live store.
    () => store
  );

  // Expose ref point picker API on window for E2E testing
  // This allows Playwright tests to trigger the real application behavior
  window.refPointPickerApi = {
    showRefPointPicker,
  };

  // Initialize UI event handlers BEFORE WebXR check
  // This ensures change handlers work in E2E tests even without WebXR
  initUI(
    {
      onStartRecording: handleStartTap,
      // The summary shows the errors; the HUD only needs the Stop to settle.
      onStopRecording: async () => {
        await recordingSessionHandlers.handleStopRecording();
      },
      onMarkRefPoint: () => refPointHandlers.handleMarkRefPoint(),
      onMarkNewRefPoint: () =>
        refPointHandlers.handleMarkRefPoint({ forceNew: true }),
      onToggleMap: handleToggleMap,
      onMapZoomIn: handleMapZoomIn,
      onMapZoomOut: handleMapZoomOut,
    },
    stopWord
  );

  // The in-recording settings wheel (2026-09-02, `?debug=1` only): mounted
  // here at init, not on AR entry, so it exists in every HUD state and in
  // the e2e harness, which never enters a real AR session. It follows the
  // recordings itself and dispatches nothing until touched.
  if (debugUiWanted && !debugWheel) {
    const overlayRoot = document.getElementById('app');
    if (overlayRoot) {
      sunCheckUi = createRecorderSunCheck({
        store,
        appContainer: overlayRoot,
        getScene,
        getArWorldGroup,
        isStopInProgress: () => recordingSessionHandlers.isStopInProgress(),
        isReplaying: () => replayHandlers.getIsReplayMode(),
        showToast,
        confirm: showConfirmDialog,
        // The check can turn itself off on attach; the box must follow.
        onEnabledChange: (on) => debugWheel?.showSunCheck(on),
      });
      const sunCheck = sunCheckUi;
      debugWheel = createDebugWheel({
        store,
        overlayRoot,
        onSunCheckChange: (on) => sunCheck.setEnabled(on),
      });
      debugWheel.attach();
    }
  }

  // The HUD menu: its dots show only while the debug panel exists
  // (`?debug=1`), but it is always mounted, so the pill keeps its height cap
  // and `--hud-pill-bottom` tracking.
  if (!hudMenu) hudMenu = mountHudMenu();

  mountSurveyNote();
  mountMeasuring();
  splatSurface = mountSplatSurface();

  // Initialize session summary panel (shown after recording stops)
  initSessionSummary({
    onNewRecording: () => {
      // Issue 4: Soft reset instead of page reload to retain read folder permission
      void leaveSummary('button');
    },
    onViewLogs: () => {
      // Issue #5: Show log panel from summary screen
      showLogPanel();
    },
    onSharePressed: () => {
      void recordingSessionHandlers.handleSharePressed();
    },
  });

  // The Stop button's step label and the summary's zip controls follow the
  // store's sessionExport slice.
  wireSessionExportView(store, {
    renderSummary: renderSessionExport,
    renderStopStep: (label) => setStopButtonBusy(true, label),
  });
  wireEndPage(store, {
    forSplat: splatScan,
    onShow3d: () => void endPageActions.showIn3d(),
    onCreateSplat: () => void endPageActions.createSplat(),
  });
  // The same way as the browser's own Back, so the history stays right.
  document
    .getElementById('btn-replay-back')
    ?.addEventListener('click', () => window.history.back());

  wirePhotoPositions();

  // Recordings whose zip on the phone is incomplete. Each one is completed
  // (into the picked file, or a new one) or its loss accepted before the
  // next recording; until then the start screen offers no other step. Each
  // new recording loads the list again.
  wireUnfinishedRecordingsSheet();
  // Ask the browser to keep this origin's storage when the disk runs low;
  // the answer is only logged (storage-space.ts logs a refusal).
  void requestPersistentStorage(navigator.storage).then((granted) =>
    log.info(`Persistent storage: ${String(granted)}`)
  );

  // Initialize log panel (tap status to show, or from summary)
  initLogPanel();

  // Initialize toast notification system (Issue #1 Part B)
  initToast();

  // Auto-initialize OPFS storage so the start screen is ready without a
  // manual folder-pick step.
  try {
    const scenarios = await initStorage();
    folderManager.setCachedOpfsScenarios(scenarios);
    offerScenarios(scenarios);
    store.dispatch(storageOpened());
    log.info('OPFS storage initialized, found scenarios:', scenarios);
  } catch (err) {
    log.error('OPFS storage initialization failed:', err);
    store.dispatch(storageFailed());
    showError('Storage initialization failed. Please refresh the page.');
  }

  // Check all permissions early and update UI
  // This provides immediate feedback on what's available/needed
  const initialPermissions = await checkAllPermissions(neededPermissions);
  store.dispatch(permissionsRead(initialPermissions));

  // Subscribe to out-of-band permission changes so a user flipping
  // location/camera in browser settings is reflected in the start screen
  // without requiring a page reload.
  subscribePermissionChanges((result) => {
    store.dispatch(permissionsRead(result));
    if (
      result.allMandatoryReady &&
      store.getState().routing.currentScreen === 'setup' &&
      !selectStartScreen(store.getState()).recordingGivenUp
    ) {
      updateStatus('Ready - Configure scenario');
    }
  }, neededPermissions);

  initReplayUI({
    onPlayPause: () => replayHandlers.handleReplayPlayPause(),
    onSpeedChange: (speed: number) =>
      replayHandlers.handleReplaySpeedChange(speed),
    onCameraToggle: () => replayHandlers.handleReplayCameraToggle(),
    onMapToggle: () => replayHandlers.handleReplayMapToggle(),
    onMapZoomIn: () => replayHandlers.handleReplayMapZoomIn(),
    onMapZoomOut: () => replayHandlers.handleReplayMapZoomOut(),
  });

  // Update status based on permission state
  if (!initialPermissions.webxr.supported) {
    // No AR here: the start screen says so and offers the older recordings.
    stopGpsWatch(); // Clean up any GPS warm-up watch
    replayHandlers.setIsReplayMode(true);
    dropSplatSurface();
    // The page is the normal recorder's now, with the user's own settings.
    recordingOptions = loadRecordingOptions();
    store.dispatch(scanGivenUp());
    updateStatus('Replay mode: open a recordings folder');
    log.info('WebXR not supported — entered replay mode');
  } else if (initialPermissions.allMandatoryReady) {
    updateStatus('Ready - Configure scenario');
  } else {
    updateStatus('Grant permissions to continue');
  }
}

/** The questions of the browser, asked by one tap; the answers go into the
 *  store. */
async function handleRequestPermissions(): Promise<void> {
  log.info('Requesting permissions...');
  updateStatus('Requesting permissions...');
  store.dispatch(permissionsAsked());

  try {
    const result = await requestAllPermissions(neededPermissions);
    store.dispatch(permissionsAnswered(result));

    if (result.allMandatoryReady) {
      updateStatus('Ready - Configure scenario');
    } else {
      // Some permissions were denied
      const deniedList: string[] = [];
      if (!splatScan && result.geolocation.granted === false) {
        deniedList.push('Location');
      }
      if (result.camera.granted === false) {
        deniedList.push('Camera');
      }

      if (deniedList.length > 0) {
        showError(
          `${listFormatter.format(deniedList)} access denied. Please enable in browser settings.`
        );
      } else {
        updateStatus('Some permissions pending: tap Allow access');
      }
    }

    // Start GPS warm-up as soon as geolocation permission is confirmed. This
    // primes the GPS hardware so waitForZeroReference resolves faster when
    // recording starts. startGpsWatch is idempotent, so calling it again in
    // handleStartRecording with the real handler safely replaces this warm-up
    // watch.
    if (result.geolocation.granted) {
      log.info('Geolocation granted — starting GPS warm-up watch');
      startGpsWatch(() => {
        /* warm-up: discard positions */
      });
    }
  } catch (err) {
    log.error('Permission request failed:', err);
    store.dispatch(permissionQuestionFailed());
    showError('Failed to request permissions. Please try again.');
  }
}

/**
 * The start block's own guard: the disabled button is
 * the UI, this is the rule. A recording may not start while another one is
 * loaded for a replay, an incomplete zip waits for a decision or the list
 * is not known yet. The
 * hint shown when `what` is refused (logged too), null when it may start.
 *
 * While the list is not known (`checking`) the guard shows that and loads
 * it again: a start that failed after its reset (the recording folder did
 * not open, or a later step threw) leaves the list unknown with no load
 * running, and only a load can tell whether that start left an incomplete
 * zip. Moving the reset after the folder opened would not cover a start
 * that fails later, so the block stays and the reload lifts it.
 */
function refuseBlockedStart(what: string): string | null {
  if (selectStartScreen(store.getState()).replay === 'loading') {
    log.warn(`${what} refused: a recording is being loaded for a replay`);
    tellError(REPLAY_LOADING_HINT);
    return REPLAY_LOADING_HINT;
  }
  const block = selectStartBlock(selectUnfinishedSheet(store.getState()));
  if (block === null) return null;
  if (block === 'checking') {
    log.warn(`${what} refused: the incomplete zips are still being checked`);
    tellError(UNFINISHED_CHECKING_HINT);
    // A tap while the reload runs shares it: a load of its own would drop
    // the running one (only the newest load decides), so taps faster than
    // a load would never get an answer. A store reset since that reload
    // started makes its answer count for nothing, so a tap after the reset
    // starts a reload of its own.
    const counter = selectRecordingCounter(store.getState());
    if (refusedStartReload?.counter !== counter) {
      const promise = reloadAfterRefusal(what).finally(() => {
        if (refusedStartReload?.promise === promise) refusedStartReload = null;
      });
      refusedStartReload = { promise, counter };
    }
    return UNFINISHED_CHECKING_HINT;
  }
  log.warn(`${what} refused: an incomplete zip needs a decision first`);
  tellError(UNFINISHED_HINT);
  return UNFINISHED_HINT;
}

/** The reload a refused start runs and the recording counter it started
 *  at; null when none runs. */
let refusedStartReload: { promise: Promise<void>; counter: number } | null =
  null;

/** Load the list again after `what` was refused while it was checked, and
 *  say how that ended: the start may be tapped again, or a zip needs a
 *  decision first. A load dropped by a reset in between says nothing; the
 *  load after that reset decides. Never rejects. */
async function reloadAfterRefusal(what: string): Promise<void> {
  const actions = unfinishedSheetActions;
  if (actions === null) return;
  try {
    await actions.refresh();
  } catch (err) {
    log.warn('Reloading the incomplete zips failed:', err);
  }
  const block = selectStartBlock(selectUnfinishedSheet(store.getState()));
  if (block === null) {
    showToast(`The check for incomplete zips is done: tap ${what} again.`, {
      severity: 'info',
    });
  } else if (block === 'undecided') {
    tellError(UNFINISHED_HINT);
  }
}

/** What the start screen's taps do; none of them rejects. */
const startScreenActions: StartScreenActions = {
  openFolder: () => folderManager.handleOpenFolder(),
  chooseFile: () => folderManager.handleChooseSaveLocation(),
  askPermissions: () => handleRequestPermissions(),
  enterAr: async () => {
    try {
      await handleEnterAR();
    } catch {
      return; // Refused; the start screen says why.
    }
    // One that did not open leaves the start screen with the reason.
    if (selectStartScreen(store.getState()).ar === 'failed') return;
    hideSetupModal();
    showArReadyControls();
  },
  checkAgain: () => void unfinishedSheetActions?.refresh(),
  reload: () => window.location.reload(),
};

function mountStartScreen(): void {
  mountStart({
    store,
    mode: splatScan ? 'splat' : 'record',
    readOptions: () => recordingOptions,
    actions: startScreenActions,
    recordings: olderRecordings,
    useScenario: (name) => folderManager.handleScenarioChange(name),
    nameScenario: setCurrentScenarioName,
    replay: replayRecording,
  });
}

/** Replay a recording of the opened folder, on a store of its own. Leaving
 *  a replay is a reload, so nothing of a recording has to come back. A tap
 *  while one is still loading does nothing. */
async function replayRecording(id: number): Promise<void> {
  if (selectStartScreen(store.getState()).replay === 'loading') return;
  const entry = olderRecordings.entryOf(id);
  if (entry === null) {
    tellError('This recording is no longer there. Open the folder again.');
    return;
  }
  store.dispatch(replayLoading());
  const wasReplayMode = replayHandlers.getIsReplayMode();
  replayHandlers.setIsReplayMode(true);
  const { ignoreLoopClosures } = selectStartScreen(store.getState()).older;
  const started = await replayHandlers.startReplayForEntry(entry, {
    ignoreLoopClosures,
  });
  store.dispatch(replaySettled());
  if (started) {
    stopGpsWatch();
    olderRecordings.stop();
    return;
  }
  replayHandlers.setIsReplayMode(wasReplayMode);
  tellError('This recording could not be replayed. The log says why.');
}

/** Enter AR; rejects when refused, so the start screen stays. */
async function handleEnterAR(): Promise<void> {
  const refused = refuseBlockedStart('Open AR');
  if (refused !== null) throw new Error(refused);
  await enterAr();
}

/** The Start tap: refused like Enter AR while the start is blocked. */
async function handleStartTap(): Promise<void> {
  if (refuseBlockedStart('Start') !== null) return;
  await recordingSessionHandlers.handleStartRecording();
}

/** AR was left without a recording: the start screen is back. */
function showStartScreenAgain(): void {
  showSetupModal();
  olderRecordings.resume();
}

async function enterAr(): Promise<void> {
  store.dispatch(arOpening());
  // Unzipping beside the AR frame loop would cost frames and photos.
  olderRecordings.pause();
  try {
    updateStatus('Starting AR session...');

    // Re-enter guard: tear down every resource the previous AR session
    // registered (handleEnterAR runs again on back-to-setup → Enter AR).
    // Replaces the per-block dispose-first guards this function used to
    // repeat — see utils/ar-session-scope.ts.
    arSessionScope.dispose();
    // The QR HUD row is per-session state and the accumulator behind it is
    // rebuilt below, so a stale code here would be rendered against an empty
    // fold - `visit 0` for a poster this session has not seen.
    qrHud.reset();

    // Request orientation permission (required on iOS)
    // Field Test Readiness Issue #2: Check return value and warn user
    const orientationGranted = await requestOrientationPermission();
    if (!orientationGranted) {
      // Don't block AR start, but warn user about missing compass data
      log.warn('Orientation permission denied - compass data unavailable');
      showError(
        'Compass permission denied. Device orientation will be unavailable.'
      );
    }

    // The relocalization feed runs on every Enter AR: it is the only
    // producer of the recording's relocalization actions, so no setting
    // switches it off. A start failure is logged by the scope and never
    // stops Enter AR.
    arSessionScope.wire('Relocalization feed', true, () =>
      wireRelocalizationFeed()
    );
    // The perf samples' frame feed. It reads the current recording's window
    // each frame (a finished window ignores late frames), so it runs for the
    // whole AR session.
    arSessionScope.wire('Perf samples', true, () =>
      wirePerfSampleFrames({
        getWindow: () => recordingSessionHandlers.getPerfSampleWindow(),
        getRendererInfo: () => getRenderer()?.info ?? null,
      })
    );

    // The measuring mode aims with each frame. After the relocalization feed,
    // so that a jump is known before the frame is measured with.
    arSessionScope.wire('Measuring', measuring !== null, () =>
      registerXrFrameUpdate((context) => measuring?.onXrFrame(context))
    );

    // F3 (2026-07-04): react to a SYSTEM-initiated session end (Android back
    // gesture ends the XRSession directly — uncancelable). Mid-recording this
    // auto-stops + saves and lands on the summary with a toast; in AR_READY it
    // returns to setup. The framework clears this callback on every session
    // end, so it is re-registered here on each Enter AR.
    const systemSessionEndHandler = createSystemSessionEndHandler({
      getCurrentScreen,
      stopRecording: () => recordingSessionHandlers.handleStopRecording(),
      replaceScreen: replaceScreenState,
      showSetupUi: showStartScreenAgain,
      showToast: (message) => showToast(message),
      showError,
    });

    const appContainer = document.getElementById('app');
    if (!appContainer) {
      throw new Error('Missing #app container element');
    }

    // ONE callbacks struct for the whole session (surface-reduction step 1 —
    // replaces the former pre/post-init setter calls; initAR unpacks it once
    // and resetWebXRState clears every slot at session end). The closures
    // read `store` and the `arSessionResources` slots at FIRE time, so
    // resources created after initAR — and per-recording swaps — are picked
    // up without re-registration (see ar/ar-session-resources.ts).
    const sessionCallbacks: ArSessionCallbacks = {
      // Field Test Readiness Issue #8: warn the user when depth is unavailable
      depth: {
        onCaptured: handleDepthSampleCaptured,
        onUnavailable: () => {
          log.warn('Depth sensing unavailable - device may not support it');
          if (splatSurface) {
            splatSurface.depthUnavailable();
            return;
          }
          showError(
            'Depth sensing unavailable. Your device may not support this feature.'
          );
        },
      },
      // Live QR (opt-in): only when QR is enabled, so a disabled session never
      // builds the camera-frame source. The producer is created after initAR
      // (handleEnterAR's arWorldGroup block) and forwarded frames here.
      ...(recordingOptions.qr.enabled
        ? {
            cameraFrame: {
              onFrame: (frame) => {
                arSessionResources.qrProducer?.offerFrame(frame);
                refreshQrStatus();
              },
            },
          }
        : {}),
      // Tracking pipeline: store + callbacks together. Enables the tracking
      // slice and the XRReferenceSpace reset event listener. When tracking
      // resumes after an origin reset (Case 2), the store's
      // odometryTrackingRestarted reducer clears stale data and accumulates
      // offsets so alignment continues correctly across resets. The store
      // is the one live store; a new recording resets it, tracking slice
      // included, as a new store started it.
      tracking: {
        store,
        onRestarted: (payload) => {
          // The odometry frame just moved under every stored QR pose, so
          // sightings either side of this are not comparable. Without this
          // call the segmentation gate exists but can never fire, and the
          // mint would average two frames into a plausible-looking anchor.
          // It runs BEFORE the dispatch: the feeder keeps the alignment the
          // closing segment ended with, for that segment's codes, and the
          // restart's reducer wipes it.
          arSessionResources.qrSightingFeeder?.noteFrameChange();
          // An origin reset is not a relocalization: the feed starts over.
          arSessionResources.relocalizationFeed?.forget();
          store.dispatch(odometryTrackingRestarted(payload));
          updateArInfo('');
          log.info('AR tracking restarted — alignment correction dispatched');
        },
        onLost: () => {
          updateArInfo('⚠️ LOST');
          // Forget the last pose: the pose jump across a loss must never be
          // recorded as a relocalization.
          arSessionResources.relocalizationFeed?.forget();
          // A scan for a splat has its own line for it.
          if (splatSurface) return;
          showError(
            'AR tracking lost. Try moving to a well-lit area with more visual features.'
          );
        },
        // Seamless recovery (Case 1: same coordinate frame) — clears the
        // "LOST" UI warning without dispatching an alignment correction.
        onRecovered: () => {
          arSessionResources.relocalizationFeed?.forget();
          updateArInfo('');
          log.info('AR tracking recovered (same coordinate frame)');
        },
      },
      // Image capture (Issue #11: onFailed tracks capture failures; user
      // feedback: onSuspicious logs black/empty frames).
      imageCapture: {
        onCaptured: handleImageCaptured,
        getScreenRotation,
        onFailed: () => {
          splatSurface?.photoLost();
          recordingSessionHandlers.recordCaptureFailure();
        },
        onSuspicious: (blobSize: number, frameIndex: number) => {
          // Log suspicious images so they appear in the expandable log panel
          log.error(
            `Suspicious image detected at frame ${frameIndex}: ` +
              `size ${blobSize} bytes - image may be black/empty. ` +
              `This can occur when WebGL hasn't composited the frame yet.`
          );
        },
        // Stable wrapper over the PER-RECORDING quality-gate Worker analyzer
        // (recordings start/stop within one AR session, so the Worker itself
        // cannot be an init-time constant). While no recording-owned analyzer
        // is active the wrapper accepts every frame — same fail-open outcome
        // as the framework's no-analyzer path; the manager only calls it when
        // qualityFilter.enabled anyway.
        qualityAnalyzer: async (frame) => {
          const verdict = activeImageQualityAnalyzer
            ? await activeImageQualityAnalyzer(frame)
            : { accept: true, reason: null };
          // Held back for the light, not for the speed.
          if (verdict.reason === 'black') splatSurface?.photoLost();
          return verdict;
        },
      },
      // Render-cadence tick (~60+ Hz) driving the stats panels, alignment
      // lerper, camera follower and map reprojection — see ar/create-ar-frame-tick.ts.
      onFrame: createArFrameTick({
        resources: arSessionResources,
        getCamera,
      }),
      // Once per session; the framework logs the error and tries again.
      onRenderError: () => {
        showError(
          'The 3D view cannot be drawn right now. A running recording goes on. If the view stays away, leave AR and start it again.'
        );
      },
      // F3 (2026-07-04): react to a SYSTEM-initiated session end (Android back
      // gesture ends the XRSession directly — uncancelable). Mid-recording
      // this auto-stops + saves and lands on the summary with a toast; in
      // AR_READY it returns to setup. The framework clears this callback on
      // every session end, so it rides along on each Enter AR.
      // Fire-and-forget: the handler resolves its own errors (showError); the
      // framework callback contract is synchronous.
      onSessionEnd: (info) => {
        // The revisit worker with its tiles and a request for survey points
        // stop with the session, not at the next Enter AR; the revisit log
        // stays readable for the copy button.
        arSessionResources.revisitCorrection?.dispose();
        arSessionResources.stopSurveyPointLoading?.();
        void systemSessionEndHandler(info);
      },
    };

    // Live depth occluder (opt-in, off by default): request the
    // `cpu-optimized` depth-sensing feature for the live occluder even when
    // depth *recording* is off, so the session negotiates the depth stream the
    // occluder consumes. The render-side integration (the full-screen
    // DepthOccluder fed per frame) is wired below once arWorldGroup exists; its
    // on-device occlusion quality is still being tuned.
    await initAR(
      appContainer,
      recordingOptions.arCrashIsolation,
      {
        requestDepthOcclusion:
          recordingOptions.occupancy.liveOcclusion === true,
      },
      sessionCallbacks
    );

    // Attach the recorder scene graph (visualizers, occupancy, QR, ref-point
    // views) to whatever initAR produced. Each block registers its own
    // teardown in arSessionScope; see ar/wire-ar-scene.ts.
    const arWorldGroup = getArWorldGroup();
    const arScene = getScene();
    if (arWorldGroup && arScene) {
      wireArScene({
        arWorldGroup,
        arScene,
        appContainer,
        options: recordingOptions,
        viewCoverage: splatScan,
        scope: arSessionScope,
        resources: arSessionResources,
        store,
        onQrLevelState: (text, state) => {
          qrHud.noteLevelState(text, state);
          refreshQrStatus();
        },
        // The row follows recorded detections too, not only camera frames: the
        // capture veto pauses frames while a level fetch is in flight.
        onQrStateChanged: refreshQrStatus,
        onQrCaptureTiming: (timing) =>
          recordingSessionHandlers
            .getPerfSampleWindow()
            ?.qrCapture(timing.blitReadbackMs + timing.flipCopyMs),
        surveyPointSources,
      });
      // The sun check starts here if its wheel box is on (sun-overlay M3).
      if (sunCheckUi) {
        attachSunCheckToSession(
          sunCheckUi,
          arSessionScope,
          registerSessionDisposer
        );
      }
    }

    // Issue #2 fix: Update status to match AR_READY state per Application State Machine
    updateStatus('AR active - Tap Start to record');

    // Subscribe to tracking quality changes so the HUD reflects alignment
    // health, attached again at each new recording.
    const unsubscribeTrackingQuality = subscribeHudToTrackingQuality({
      store,
      updateHud: updateTrackingQuality,
    });
    arSessionScope.add(
      'Tracking-quality subscription',
      unsubscribeTrackingQuality
    );

    // Issue 7 Phase 2: Push AR screen state for back-button navigation
    pushScreenState('ar');
    store.dispatch(arOpened());
  } catch (err) {
    log.error('AR init failed:', err);
    // Field Test Readiness Issue #4: Provide specific error messages
    const userMessage = getXrErrorMessage(err);
    showError(userMessage);
    store.dispatch(arFailed(userMessage));
    // Issue #10: If initAR succeeded but a later step threw, the XR session
    // is left running with incomplete wiring. Tear it down to free GPU
    // resources and avoid a broken half-initialized state. The scope goes
    // first: every resource registered before the throw (frame feeds,
    // visualizers, store subscriptions) lives there, and endARSession knows
    // nothing about it - without this line they kept running against the
    // dead session until the next Enter AR (simplify loop, 2026-09-04).
    arSessionScope.dispose();
    try {
      await endARSession();
    } catch (cleanupErr) {
      log.error(
        'Failed to clean up AR session after init failure:',
        cleanupErr
      );
    }
    olderRecordings.resume();
  }
}

/**
 * Get current device screen rotation in degrees (0, 90, 180, 270).
 * Used for image capture metadata.
 */
function getScreenRotation(): number {
  // Use Screen Orientation API if available
  if (screen.orientation && typeof screen.orientation.angle === 'number') {
    return screen.orientation.angle;
  }
  // Fallback to deprecated window.orientation
  if (typeof window.orientation === 'number') {
    // window.orientation is deprecated but provides a fallback. It may return
    // negative values (e.g., -90), so we normalize it to the 0-360 range.
    const angle = (window.orientation + 360) % 360;
    return angle;
  }
  return 0;
}

/**
 * Handle a captured image - dispatch action and write to disk.
 *
 * DESIGN NOTE: We intentionally dispatch the action BEFORE awaiting the file write.
 * This ensures actions are logged in chronological capture order. If we awaited
 * writeFrame first, slower writes could complete after faster ones, causing
 * out-of-order actions (e.g., frame-11 dispatched before frame-10).
 *
 * The tradeoff is that a failed write leaves a dangling file reference in the
 * action log. This is acceptable because:
 * 1. Write failures are rare (permissions validated at session start)
 * 2. Failures are logged for debugging
 * 3. Replay can gracefully skip missing files with a warning
 */
function handleImageCaptured(image: CapturedImage): void {
  // Issue #11: Record successful capture (resets consecutive failure counter)
  recordingSessionHandlers.recordCaptureSuccess();

  // Update live frame counter in HUD so user can see captures are happening
  updateFrameCount(image.frameIndex);
  splatSurface?.photoSaved(image.frameIndex);

  const filename = `frame-${String(image.frameIndex).padStart(6, '0')}.jpg`;

  // Cache the blob BEFORE dispatch so the frame tiles can resolve it
  // synchronously when they react to the add2dImage action. The cache
  // exists only while the tiles are wired (ar/wire-ar-scene.ts), so a
  // session without them keeps no JPEG in memory.
  arSessionResources.liveFrameBlobs?.set(
    `${SESSION_IMAGES_DIR}/${filename}`,
    image.blob
  );

  // Dispatch first to preserve chronological action order (see DESIGN NOTE above)
  // Raw WebXR position — the reducer applies WebXR→NUE conversion
  store.dispatch(
    add2dImage({
      imageFile: `${SESSION_IMAGES_DIR}/${filename}`,
      position: [image.position.x, image.position.y, image.position.z],
      rotation: [
        image.rotation.x,
        image.rotation.y,
        image.rotation.z,
        image.rotation.w,
      ],
      screenRotation: image.screenRotation,
      capturedAt: image.timestamp,
      // Persist the encoded pixel dimensions so the frame-tile visualizer can
      // render each tile at its true aspect ratio; undefined for captures that
      // lack dimensions. The payload is listed field by field, never spread,
      // so adding a field to `CapturedImage` cannot silently leak into it.
      width: image.width,
      height: image.height,
    })
  );

  // The revisit correction (when on) checks the capture on its worker.
  arSessionResources.revisitCorrection?.onCapture(image);
  arSessionResources.viewCoverage?.onCapture(image);

  // Write the image blob to disk asynchronously
  // Track failures to warn user if storage becomes unavailable
  // A1 fix: route through store.writeFrame() so NullStorageBackend works in replay
  store
    .writeFrame(image.blob, image.frameIndex)
    .then(() => recordingSessionHandlers.recordWriteSuccess())
    .catch((err) => {
      log.error('Failed to write frame:', err);
      recordingSessionHandlers.recordWriteFailure(err);
    });
}

/**
 * Handle a captured depth sample - dispatch action for replay.
 * Depth samples are stored directly in Redux actions (not separate files)
 * because with ~9 points per sample the data is lightweight (~1-2 KB), even
 * at the several samples per second a phone delivers.
 * This enables integration tests to process depth data during replay.
 * Not logged per sample: the action already carries each one into the zip,
 * and the perf note counts them per window.
 */
function handleDepthSampleCaptured(sample: DepthSample): void {
  // Dispatch the sampler's payload AS-IS. Re-building it field-by-field
  // silently dropped the optional projectionMatrix when it was added; without
  // it the occupancy grid cannot unproject the sample's points.
  store.dispatch(recordDepthSample(sample));
  arSessionResources.revisitCorrection?.onDepth(sample);
  recordingSessionHandlers.getPerfSampleWindow()?.depthSample();
}

/**
 * The map overlay, created on the first toggle (it needs the AR scene and
 * camera); null, with an error shown, before AR has started.
 */
function ensureMapOverlay(): LeafletMapOverlay | null {
  if (arSessionResources.mapOverlay) return arSessionResources.mapOverlay;
  const scene = getScene();
  const camera = getCamera();
  if (!scene || !camera) {
    log.warn('Map overlay not initialized - enter AR first');
    showError('Enter AR session before using the map');
    return null;
  }

  const overlay = new LeafletMapOverlay(scene, camera, {
    mapParent: arSessionResources.cameraFollower?.object3D,
    // Heading-up minimap rotation: live-only preference (default on), read
    // here at overlay creation. Replay keeps north-up.
    headingUp: recordingOptions.visualization.headingUpMap,
  });
  arSessionResources.mapOverlay = overlay;
  // AR-scoped like everything else, but created HERE (first toggle), so the
  // disposer registers here. `resetForNewRecording` also disposes it
  // directly (mid-session soft reset); the null check makes that safe.
  arSessionScope.add('Map overlay', () => {
    arSessionResources.mapOverlay?.dispose();
    arSessionResources.mapOverlay = null;
  });
  log.info('Map overlay created lazily on first toggle');
  return overlay;
}

/** Give the map the last GPS fix before it shows, when it has none yet. */
function seedMapGpsPosition(overlay: LeafletMapOverlay): void {
  const state = store.getState();
  const lastGpsPoint = state.gpsData?.gpsEvents?.gpsPositions?.at(-1) ?? null;
  if (lastGpsPoint && !overlay.getGpsPosition()) {
    overlay.setGpsPosition(lastGpsPoint.latitude, lastGpsPoint.longitude);
  }
}

/**
 * Redraw what the map shows once it is visible. It runs after toggle(): the
 * overlay creates its inner Leaflet map only inside show(), so a refresh
 * before it runs against no map and draws nothing. It runs on every re-show
 * too: phases without store events (e.g. AR_READY has no GPS watch) would
 * otherwise never trigger the wirer's subscriber.
 */
function refreshShownMap(): void {
  arSessionResources.refPointViews?.refreshMapMarkers();
  // The trajectory is not redrawn while the map is hidden; catch it up.
  recordingSessionHandlers.refreshMap();
}

function handleToggleMap(): void {
  const overlay = ensureMapOverlay();
  if (!overlay) return;
  seedMapGpsPosition(overlay);
  overlay.toggle();
  if (overlay.isVisible()) refreshShownMap();
  log.info(`Map overlay ${overlay.isVisible() ? 'shown' : 'hidden'}`);
}

function handleMapZoomIn(): void {
  arSessionResources.mapOverlay?.zoomIn();
}

function handleMapZoomOut(): void {
  arSessionResources.mapOverlay?.zoomOut();
}

/**
 * Exported for testing purposes.
 * Wraps handleToggleMap for the map-toggle wiring tests.
 */
export function handleToggleMapForTesting(): void {
  handleToggleMap();
}

/**
 * Exported for testing purposes.
 * Delegates to folderManager.handleScenarioChange.
 */
export function handleScenarioChangeForTesting(
  scenarioName: string
): Promise<void> {
  return folderManager.handleScenarioChange(scenarioName);
}

/**
 * Exported for testing purposes: the Start tap, with its start block.
 */
export function handleStartTapForTesting(): Promise<void> {
  return handleStartTap();
}

/**
 * Exported for testing purposes.
 * Wraps handleStartRecording to allow testing without full UI wiring.
 */
export function handleStartRecordingForTesting(): Promise<void> {
  return recordingSessionHandlers.handleStartRecording();
}

/**
 * Exported for testing purposes.
 * Wraps handleStopRecording to allow testing without full UI wiring.
 */
export function handleStopRecordingForTesting(): Promise<readonly string[]> {
  return recordingSessionHandlers.handleStopRecording();
}

/**
 * Exported for testing purposes.
 * Wraps handleEnterAR to allow testing without full UI wiring.
 */
export function handleEnterARForTesting(): Promise<void> {
  return handleEnterAR();
}

/** Exported for testing: how many captured frames the frame tiles hold. */
export function getLiveFrameBlobCountForTesting(): number {
  return arSessionResources.liveFrameBlobs?.size ?? 0;
}

/**
 * Exported for testing purposes.
 * Overrides the module-level recording options (normally loaded once at
 * bootstrap / reloaded in `main()`), so a test can exercise an Enter-AR path
 * under a specific option set (e.g. `occupancy.liveOcclusion`) without
 * re-importing the module.
 */
export function setRecordingOptionsForTesting(options: RecordingOptions): void {
  recordingOptions = options;
}

/**
 * Exported for testing purposes.
 * Wraps handleRequestPermissions to allow testing GPS warm-up (Issue 4).
 */
export function handleRequestPermissionsForTesting(): Promise<void> {
  return handleRequestPermissions();
}

/**
 * Exported for testing purposes.
 * Delegates to refPointHandlers.handleMarkRefPoint.
 */
export function handleMarkRefPointForTesting(): Promise<void> {
  return refPointHandlers.handleMarkRefPoint();
}

/**
 * Exported for testing purposes.
 * Wraps handleOpenFolder to allow testing folder scanning (Issue 1, 2026-02-27).
 */
export function handleOpenFolderForTesting(): Promise<void> {
  return folderManager.handleOpenFolder();
}

/**
 * Exported for testing purposes.
 * Wraps handleBackDuringRecording to test the back-button confirmation flow.
 */
export function leaveSummaryForTesting(via: 'button' | 'back'): Promise<void> {
  return leaveSummary(via);
}

export function handleBackDuringRecordingForTesting(): Promise<void> {
  return recordingSessionHandlers.handleBackDuringRecording();
}

// Expose test hooks on window for e2e testing (dev mode only, never in unit
// tests or production bundles). The hooks live in test-utils/e2e-hooks.ts;
// the dynamic import keeps them out of the production chunk graph, and
// Playwright's waitForTestHooks polls until the object appears, so the async
// install is invisible to the specs.
if (
  import.meta.env.DEV &&
  typeof window !== 'undefined' &&
  !import.meta.env.VITEST
) {
  void import('./test-utils/e2e-hooks').then(({ installE2eTestHooks }) =>
    installE2eTestHooks({
      getDebugWheel: () => debugWheel,
      getStore: () => store,
      muteLiveWrites: () => liveStorage.mute(),
      startRecording: () => recordingSessionHandlers.handleStartRecording(),
      stopRecording: () => recordingSessionHandlers.handleStopRecording(),
      captureImage: handleImageCaptured,
      captureDepth: handleDepthSampleCaptured,
    })
  );
}

// Bootstrap
main().catch((err) => {
  log.error('Fatal error:', err);
  showError('Fatal error during initialization.');
});
