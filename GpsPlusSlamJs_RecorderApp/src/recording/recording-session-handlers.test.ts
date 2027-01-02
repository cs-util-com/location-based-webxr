/**
 * Recording Session Handlers Tests
 *
 * Why these tests matter:
 * The recording-session-handlers module encapsulates all recording lifecycle
 * state and event handlers. These tests verify each handler's behavior in
 * isolation.
 *
 * @vitest-environment jsdom
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { RecorderStore } from '../state/recorder-store';
import {
  resetSlamAppState,
  type DiagnosticNote,
} from 'gps-plus-slam-app-framework/state';
import { createLogger } from 'gps-plus-slam-app-framework/utils/logger';
import {
  DEFAULT_RECORDING_OPTIONS,
  type RecordingOptions,
} from '../state/recording-options';
import type { StoreSubscriberDeps } from 'gps-plus-slam-app-framework/state/store-subscribers';
import type { MapData } from 'gps-plus-slam-app-framework/visualization/map-data';
import {
  gpsPathToCoverageCells,
  H3_RESOLUTION,
} from 'gps-plus-slam-app-framework/geo';

afterEach(() => {
  vi.unstubAllGlobals();
});

// ── Hoisted mocks ──────────────────────────────────────────────────────

const {
  mockResetCoordinatorState,
  mockCreateGpsPositionHandler,
  mockUpdateDeviceOrientation,
  mockStartGpsWatch,
  mockStopGpsWatch,
  mockStartOrientationWatch,
  mockStopOrientationWatch,
  mockStartAbsoluteOrientationWatch,
  mockStopAbsoluteOrientationWatch,
  mockFormatTimestamp,
  mockStartStorageSession,
  mockGetCurrentScenarioHandle,
  mockWireStoreSubscribers,
  mockCreateWriteFailureTracker,
  mockCreateCaptureFailureTracker,
  mockStartSession,
  mockEndSession,
  mockStartImageCapture,
  mockStopImageCapture,
  mockSetImageQualityAnalyzer,
  mockCreateImageQualityAnalyzer,
  mockImageQualityClientInstance,
  mockStartDepthCapture,
  mockStopDepthCapture,
  mockGetImageCaptureFrameCount,
  mockGetDepthSampleCount,
  mockGetSaveFileHandle,
  mockGetSaveFileName,
  mockGenerateSessionFilename,
  mockCreateSyncManager,
  mockSyncToExternalZip,
  mockExportSessionAsZip,
  mockEnableBeforeUnloadWarning,
  mockDisableBeforeUnloadWarning,
  mockPushScreenState,
  mockReplaceScreenState,
  mockShowRecordingControls,
  mockHideRecordingControls,
  mockSetStopButtonBusy,
  mockShowError,
  mockUpdateStatus,
  mockHideFrameCount,
  mockShowSessionSummary,
  mockShareSessionZip,
  mockShowConfirmDialog,
  mockGpsEventVisualizer,
  mockRefPointVisualizer,
  mockComputeFusedPath,
  mockCreateGpsErrorHandler,
  mockGetCurrentArPose,
  mockCalcGpsCoords,
  mockGetBuildInfo,
  mockSyncManagerInstance,
  mockWriteFailureTrackerInstance,
  mockCaptureFailureTrackerInstance,
  mockUnsubscribe,
} = vi.hoisted(() => {
  const mockSyncManagerInstance = {
    start: vi.fn(),
    stop: vi.fn(),
    syncNow: vi.fn().mockResolvedValue(undefined),
    stopAndSettle: vi.fn().mockResolvedValue(undefined),
    getStatus: vi.fn().mockReturnValue({ state: 'idle' }),
  };

  const mockWriteFailureTrackerInstance = {
    recordSuccess: vi.fn(),
    recordFailure: vi.fn(),
    getFailureCount: vi.fn().mockReturnValue(0),
    getTotalFailureCount: vi.fn().mockReturnValue(0),
    hasWarned: vi.fn().mockReturnValue(false),
    reset: vi.fn(),
  };

  const mockCaptureFailureTrackerInstance = {
    recordSuccess: vi.fn(),
    recordFailure: vi.fn(),
    getFailureCount: vi.fn().mockReturnValue(0),
    getTotalFailureCount: vi.fn().mockReturnValue(0),
    hasWarned: vi.fn().mockReturnValue(false),
    reset: vi.fn(),
  };

  const mockUnsubscribe = vi.fn();

  const mockImageQualityClientInstance = {
    analyze: vi.fn().mockResolvedValue({ accept: true, reason: null }),
    dispose: vi.fn(),
  };

  return {
    mockSetImageQualityAnalyzer: vi.fn(),
    mockCreateImageQualityAnalyzer: vi
      .fn()
      .mockReturnValue(mockImageQualityClientInstance),
    mockImageQualityClientInstance,
    mockResetCoordinatorState: vi.fn(),
    mockCreateGpsPositionHandler: vi.fn().mockReturnValue(() => {}),
    mockUpdateDeviceOrientation: vi.fn(),
    mockStartGpsWatch: vi.fn(),
    mockStopGpsWatch: vi.fn(),
    mockStartOrientationWatch: vi.fn(),
    mockStopOrientationWatch: vi.fn(),
    mockStartAbsoluteOrientationWatch: vi.fn().mockResolvedValue(undefined),
    mockStopAbsoluteOrientationWatch: vi.fn(),
    mockFormatTimestamp: vi.fn().mockReturnValue('2026-01-01_12-00-00'),
    mockStartStorageSession: vi.fn().mockResolvedValue(undefined),
    mockGetCurrentScenarioHandle: vi
      .fn()
      .mockReturnValue(null as FileSystemDirectoryHandle | null),
    mockWireStoreSubscribers: vi.fn().mockReturnValue(mockUnsubscribe),
    mockCreateWriteFailureTracker: vi
      .fn()
      .mockReturnValue(mockWriteFailureTrackerInstance),
    mockCreateCaptureFailureTracker: vi
      .fn()
      .mockReturnValue(mockCaptureFailureTrackerInstance),
    mockStartSession: vi.fn((payload: unknown) => ({
      type: 'recording/startSession',
      payload,
    })),
    mockEndSession: vi.fn(() => ({ type: 'recording/endSession' })),
    mockStartImageCapture: vi.fn(),
    mockStopImageCapture: vi.fn(),
    mockStartDepthCapture: vi.fn(),
    mockStopDepthCapture: vi.fn(),
    mockGetImageCaptureFrameCount: vi.fn().mockReturnValue(0),
    mockGetDepthSampleCount: vi.fn().mockReturnValue(0),
    mockGetSaveFileHandle: vi.fn().mockReturnValue(null),
    mockGetSaveFileName: vi.fn().mockReturnValue(null),
    mockGenerateSessionFilename: vi
      .fn()
      .mockReturnValue('2026-01-01_12-00-00utc.zip'),
    mockCreateSyncManager: vi.fn().mockReturnValue(mockSyncManagerInstance),
    mockSyncToExternalZip: vi
      .fn()
      .mockResolvedValue({ blob: new Blob(['ext']), fileCount: 1 }),
    mockExportSessionAsZip: vi
      .fn()
      .mockResolvedValue({ blob: new Blob(['test']), fileCount: 1 }),
    mockEnableBeforeUnloadWarning: vi.fn(),
    mockDisableBeforeUnloadWarning: vi.fn(),
    mockPushScreenState: vi.fn(),
    mockReplaceScreenState: vi.fn(),
    mockShowRecordingControls: vi.fn(),
    mockHideRecordingControls: vi.fn(),
    mockSetStopButtonBusy: vi.fn(),
    mockShowError: vi.fn(),
    mockUpdateStatus: vi.fn(),
    mockHideFrameCount: vi.fn(),
    mockShowSessionSummary: vi.fn(),
    mockShareSessionZip: vi.fn().mockResolvedValue(undefined),
    mockShowConfirmDialog: vi.fn().mockResolvedValue(false),
    mockGpsEventVisualizer: {
      clearAll: vi.fn(),
      setVisible: vi.fn(),
      getCounts: vi.fn().mockReturnValue({ raw: 0, fused: 0, snapshots: 0 }),
      getAlignmentSnapshotPositions: vi.fn().mockReturnValue([]),
    },
    mockRefPointVisualizer: {
      setZeroRef: vi.fn(),
    },
    mockComputeFusedPath: vi.fn().mockReturnValue([]),
    mockCreateGpsErrorHandler: vi.fn().mockReturnValue(() => {}),
    mockGetCurrentArPose: vi.fn().mockReturnValue(null),
    mockCalcGpsCoords: vi
      .fn()
      .mockImplementation(
        (_origin: { lat: number; lon: number }, pos: number[]) => ({
          lat: 50 + pos[0] * 0.00001,
          lon: 8 + pos[2] * 0.00001,
        })
      ),
    mockGetBuildInfo: vi.fn().mockReturnValue({
      commitHash: 'abc1234',
      appVersion: '0.1.0',
      libraryVersion: '1.0.0',
      frameworkVersion: '0.1.0',
      buildTime: '2026-04-20T10:00:00.000Z',
    }),
    mockSyncManagerInstance,
    mockWriteFailureTrackerInstance,
    mockCaptureFailureTrackerInstance,
    mockUnsubscribe,
  };
});

// ── Module mocks ───────────────────────────────────────────────────────

vi.mock('gps-plus-slam-app-framework/state/gps-event-coordinator', () => ({
  resetCoordinatorState: mockResetCoordinatorState,
  createGpsPositionHandler: mockCreateGpsPositionHandler,
  updateDeviceOrientation: mockUpdateDeviceOrientation,
}));

vi.mock('gps-plus-slam-app-framework/sensors/gps', () => ({
  startGpsWatch: mockStartGpsWatch,
  stopGpsWatch: mockStopGpsWatch,
  startOrientationWatch: mockStartOrientationWatch,
  stopOrientationWatch: mockStopOrientationWatch,
}));

const mockGeolocationState = vi.hoisted(() =>
  vi.fn(() => Promise.resolve('granted'))
);
vi.mock('gps-plus-slam-app-framework/sensors/permission-state', () => ({
  geolocationPermissionState: mockGeolocationState,
}));
vi.mock('gps-plus-slam-app-framework/sensors/absolute-orientation', () => ({
  startAbsoluteOrientationWatch: mockStartAbsoluteOrientationWatch,
  stopAbsoluteOrientationWatch: mockStopAbsoluteOrientationWatch,
  // null → the live-HUD poll is a no-op in tests (no leaked HUD writes).
  getLatestAbsoluteOrientation: vi.fn().mockReturnValue(null),
}));

vi.mock('gps-plus-slam-app-framework/storage/file-system-utils', () => ({
  formatTimestamp: mockFormatTimestamp,
}));

vi.mock('../storage/scenario-storage', () => ({
  startSession: mockStartStorageSession,
  getCurrentScenarioHandle: mockGetCurrentScenarioHandle,
}));

vi.mock('gps-plus-slam-app-framework/state/store-subscribers', () => ({
  wireStoreSubscribers: mockWireStoreSubscribers,
}));

// NOTE: '../ui/ref-point-map-markers' is intentionally NOT mocked: the
// handlers only use the pure refPointEntriesToMarkerData mapping. The view
// wirers live in the AR-scoped ui/ref-point-view-wiring.ts, covered by its own tests.

// Spy on the recording actions at their true source (post-barrel-removal
// import path). Spread the actual module so every other symbol stays real.
vi.mock(
  'gps-plus-slam-app-framework/state/recording-slice',
  async (importOriginal) => ({
    ...(await importOriginal<Record<string, unknown>>()),
    startSession: mockStartSession,
    endSession: mockEndSession,
  })
);

vi.mock('../storage/write-failure-tracker', () => ({
  createWriteFailureTracker: mockCreateWriteFailureTracker,
}));

vi.mock('gps-plus-slam-app-framework/ar/capture-failure-tracker', () => ({
  createCaptureFailureTracker: mockCreateCaptureFailureTracker,
}));

// NOTE: setImageQualityAnalyzer is no longer a framework export (setter fold,
// surface-reduction step 1) — it is an injected dep from main.ts now, so
// `mockSetImageQualityAnalyzer` is wired through createMockDeps below instead.
vi.mock('gps-plus-slam-app-framework/ar/webxr-session', () => ({
  startImageCapture: mockStartImageCapture,
  stopImageCapture: mockStopImageCapture,
  startDepthCapture: mockStartDepthCapture,
  stopDepthCapture: mockStopDepthCapture,
  getImageCaptureFrameCount: mockGetImageCaptureFrameCount,
  getDepthSampleCount: mockGetDepthSampleCount,
  getCurrentArPose: mockGetCurrentArPose,
}));

vi.mock('./image-quality-client', () => ({
  createImageQualityAnalyzer: mockCreateImageQualityAnalyzer,
}));

vi.mock('../storage/external-file-storage', () => ({
  getSaveFileHandle: mockGetSaveFileHandle,
  getSaveFileName: mockGetSaveFileName,
  generateSessionFilename: mockGenerateSessionFilename,
}));

vi.mock('../storage/sync-manager', () => ({
  createSyncManager: mockCreateSyncManager,
}));

const mockPendingExportStore = vi.hoisted(() => ({
  list: vi.fn().mockResolvedValue([]),
  add: vi.fn().mockResolvedValue([]),
  remove: vi.fn().mockResolvedValue([]),
}));
vi.mock('../storage/pending-exports', () => ({
  pendingExportStore: mockPendingExportStore,
}));

const { mockReleaseRecordingFolder, mockKeepZipOnly } = vi.hoisted(() => ({
  mockReleaseRecordingFolder: vi.fn().mockResolvedValue({ kind: 'released' }),
  mockKeepZipOnly: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('./unfinished-recordings-app', () => ({
  releaseRecordingFolder: mockReleaseRecordingFolder,
  countRecordingFiles: vi.fn().mockResolvedValue(3),
  keepZipOnly: mockKeepZipOnly,
  loadUnfinishedRecordings: vi
    .fn()
    .mockResolvedValue({ entries: [], unlisted: [] }),
}));

vi.mock('../storage/scenario-zip-export', () => ({
  syncScenarioSessionToExternalZip: mockSyncToExternalZip,
  exportScenarioSessionAsZip: mockExportSessionAsZip,
}));

vi.mock('../ui/navigation', () => ({
  enableBeforeUnloadWarning: mockEnableBeforeUnloadWarning,
  disableBeforeUnloadWarning: mockDisableBeforeUnloadWarning,
  pushScreenState: mockPushScreenState,
  replaceScreenState: mockReplaceScreenState,
}));

vi.mock('../ui/hud', () => ({
  showRecordingControls: mockShowRecordingControls,
  hideRecordingControls: mockHideRecordingControls,
  setStopButtonBusy: mockSetStopButtonBusy,
  showError: mockShowError,
  updateStatus: mockUpdateStatus,
  hideFrameCount: mockHideFrameCount,
  hideTrackingQuality: vi.fn(),
  updateRefPointButtonLabel: vi.fn(),
  setNewRefPointButtonVisible: vi.fn(),
  setAbsCompassStatus: vi.fn(),
  hideAbsCompass: vi.fn(),
  hideQrStatus: vi.fn(),
  setQrStatus: vi.fn(),
}));

const mockShowToast = vi.hoisted(() => vi.fn());
vi.mock('../ui/toast', () => ({
  showToast: mockShowToast,
  TOAST_DURATION_ERROR: 8000,
}));

vi.mock('../ui/session-summary', () => ({
  showSessionSummary: mockShowSessionSummary,
  shareSessionZip: mockShareSessionZip,
}));

vi.mock('../ui/confirm-dialog', () => ({
  showConfirmDialog: mockShowConfirmDialog,
}));

vi.mock('gps-plus-slam-app-framework/visualization/gps-event-markers', () => ({
  gpsEventVisualizer: mockGpsEventVisualizer,
}));

// NOTE: the handlers import the visualizer singleton from the LOCAL module
// (../visualization/ref-point-visualizer) — an earlier mock of the framework
// path 'gps-plus-slam-app-framework/visualization/reference-points' was stale
// and never intercepted, which went unnoticed while no test exercised the
// zeroRef path (getCurrentScenarioHandle defaulted to null).
vi.mock('../visualization/ref-point-visualizer', () => ({
  refPointVisualizer: mockRefPointVisualizer,
}));

vi.mock('gps-plus-slam-app-framework/utils/fused-path', () => ({
  computeFusedPath: mockComputeFusedPath,
}));

vi.mock('gps-plus-slam-app-framework/sensors/gps-error-handler', () => ({
  createGpsErrorHandler: mockCreateGpsErrorHandler,
}));

vi.mock('gps-plus-slam-app-framework/core', async (importOriginal) => ({
  // The places of the measurements are worked out for real.
  webxrToNUE: (await importOriginal<{ webxrToNUE: unknown }>()).webxrToNUE,
  calcGpsCoords: mockCalcGpsCoords,
  magneticHeadingFromEnuQuat: vi.fn().mockReturnValue(0),
}));

vi.mock('gps-plus-slam-app-framework/utils/build-info', () => ({
  getBuildInfo: mockGetBuildInfo,
}));

const { mockFlushOccluderMeshLogs } = vi.hoisted(() => ({
  mockFlushOccluderMeshLogs: vi.fn(),
}));
vi.mock(
  'gps-plus-slam-app-framework/visualization/occluder-mesh-worker-client',
  () => ({ flushOccluderMeshLogs: mockFlushOccluderMeshLogs })
);

// A silent logger that still feeds its subscribers, so the session log
// collector sees the lines these handlers write.
vi.mock('gps-plus-slam-app-framework/utils/logger', () => {
  type Entry = {
    timestamp: number;
    level: number;
    tag: string;
    message: string;
  };
  const listeners = new Set<(entry: Entry) => void>();
  const emit =
    (level: number) =>
    (...args: unknown[]): void => {
      const entry = {
        timestamp: 0,
        level,
        tag: 'Test',
        message: args.map(String).join(' '),
      };
      for (const listener of listeners) listener(entry);
    };
  return {
    /** How many collectors listen now (test-only). */
    listenerCountForTesting: () => listeners.size,
    LogLevel: { 0: 'DEBUG', 1: 'INFO', 2: 'WARN', 3: 'ERROR' },
    subscribeToLogs: (listener: (entry: Entry) => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    createLogger: () => ({
      info: vi.fn(emit(1)),
      warn: vi.fn(emit(2)),
      error: vi.fn(emit(3)),
      debug: vi.fn(emit(0)),
    }),
  };
});

// ── Imports (after mocks) ──────────────────────────────────────────────

import {
  createRecordingSessionHandlers,
  type RecordingSessionHandlers,
  type RecordingSessionDeps,
} from './recording-session-handlers';
import {
  selectSessionExport,
  sessionExportReducer,
} from '../state/session-export-slice';
import {
  actionsNotSaved,
  FINAL_SAVE_FAILED,
  imagesNotSaved,
  imageCaptureFailures,
  SESSION_JSON_NOT_SAVED,
} from './stop-recording';
import { pickedZipHandles } from '../storage/picked-zip-handles';
import { selectPhotoPositions } from '../state/photo-positions-slice';
import type { PhotoPositionsRequest } from './photo-positions-job';
import { measurementsReducer } from '../state/measurements-slice';
import { pointActions } from '../test-utils/measuring-rays';

// ── Helpers ────────────────────────────────────────────────────────────

function createMockStore(): RecorderStore {
  // The packaging state runs the real reducer, so the job's own start and
  // outcome are what the handlers read back.
  let sessionExport = sessionExportReducer(undefined, { type: '@@init' });
  const base = {
    gpsData: {
      gpsEvents: {
        gpsPositions: [],
        odometryPositions: [],
      },
      referencePoints: [],
    },
    recording: {
      sessionMetadata: {
        contextTag: 'TestScenario',
        sessionName: 'test-session',
        startTime: 1000000,
      },
      failedWriteCount: 0,
    },
    scenario: {
      currentScenarioName: 'TestScenario',
    },
    refPoints: { entries: [] },
    routing: { currentScreen: 'ar' },
  };
  return {
    getState: vi.fn(() => ({ ...base, sessionExport })),
    subscribe: vi.fn().mockReturnValue(() => {}),
    dispatch: vi.fn((action: { type: string }) => {
      sessionExport = sessionExportReducer(sessionExport, action);
      return action;
    }),
    replaceReducer: vi.fn(),
    writeFrame: vi.fn().mockResolvedValue(undefined),
    writeSessionMetadata: vi.fn().mockResolvedValue(undefined),
    flushPendingActionWrites: vi.fn().mockResolvedValue(undefined),
    flushPendingFrameWrites: vi.fn().mockResolvedValue(undefined),
  } as unknown as RecorderStore;
}

const defaultOptions: RecordingOptions = {
  images: {
    enabled: false,
    intervalMs: 1000,
    quality: 0.8,
    resolutionDivisor: 1,
    motionFilter: { ...DEFAULT_RECORDING_OPTIONS.images.motionFilter },
    qualityFilter: { ...DEFAULT_RECORDING_OPTIONS.images.qualityFilter },
  },
  depth: { enabled: false, intervalMs: 1000, gridSize: 3, rgb: true },
  arCrashIsolation: { ...DEFAULT_RECORDING_OPTIONS.arCrashIsolation },
  occupancy: { ...DEFAULT_RECORDING_OPTIONS.occupancy },
  frameTileDisplay: { ...DEFAULT_RECORDING_OPTIONS.frameTileDisplay },
  visualization: { ...DEFAULT_RECORDING_OPTIONS.visualization },
  qr: { ...DEFAULT_RECORDING_OPTIONS.qr },
  compassDebug: { ...DEFAULT_RECORDING_OPTIONS.compassDebug },
  arSpaceCorrection: { ...DEFAULT_RECORDING_OPTIONS.arSpaceCorrection },
  revisitCorrection: { ...DEFAULT_RECORDING_OPTIONS.revisitCorrection },
};

/** A perf-sample window whose calls the tests read. */
function fakePerfSamples() {
  return {
    frame: vi.fn(),
    qrCapture: vi.fn(),
    depthSample: vi.fn(),
    revisitSwitch: vi.fn(),
    gpsFix: vi.fn(),
    qualityVerdict: vi.fn(),
    finish: vi.fn(),
  };
}

function createMockDeps(
  overrides?: Partial<RecordingSessionDeps>
): RecordingSessionDeps {
  const mockStore = createMockStore();
  return {
    getStore: () => mockStore,
    getRecordingOptions: () => defaultOptions,
    getMapOverlay: () => null,
    getQrSightingFeeder: () => null,
    getSessionNotes: () => '',
    waitForZeroReference: vi.fn().mockResolvedValue(null),
    loadAndDisplayRefPoints: vi
      .fn()
      .mockResolvedValue({ refPointCount: 0, observationCount: 0 }),
    collectTrackerErrors: vi.fn(),
    applyAlignmentMatrix: vi.fn(),
    setImageQualityAnalyzer: mockSetImageQualityAnalyzer,
    startPerfSamples: () => null,
    recordDeviceInfo: () => {},
    endArSession: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

// ── Tests ──────────────────────────────────────────────────────────────

describe('createRecordingSessionHandlers', () => {
  let handlers: RecordingSessionHandlers;
  let deps: RecordingSessionDeps;

  beforeEach(() => {
    vi.clearAllMocks();
    deps = createMockDeps();
    handlers = createRecordingSessionHandlers(deps);
  });

  // --- Factory creation ---

  it('should return an object with all expected methods', () => {
    // Why: Verify the factory produces the correct public interface
    expect(handlers).toBeDefined();
    expect(typeof handlers.handleStartRecording).toBe('function');
    expect(typeof handlers.handleStopRecording).toBe('function');
    expect(typeof handlers.handleBackDuringRecording).toBe('function');
    expect(typeof handlers.getCurrentSessionName).toBe('function');
    expect(typeof handlers.setCurrentSessionName).toBe('function');
    expect(typeof handlers.recordWriteSuccess).toBe('function');
    expect(typeof handlers.recordWriteFailure).toBe('function');
    expect(typeof handlers.recordCaptureSuccess).toBe('function');
    expect(typeof handlers.recordCaptureFailure).toBe('function');
    expect(typeof handlers.cleanupForNewRecording).toBe('function');
    expect(typeof handlers.reset).toBe('function');
  });

  // --- State accessors ---

  it('should return empty session name initially', () => {
    // Why: Session name is only set when recording starts
    expect(handlers.getCurrentSessionName()).toBe('');
  });

  it('should allow setting session name', () => {
    // Why: main.ts needs to set session name in some scenarios
    handlers.setCurrentSessionName('my-session');
    expect(handlers.getCurrentSessionName()).toBe('my-session');
  });
});

describe('handleStartRecording', () => {
  let handlers: RecordingSessionHandlers;
  let deps: RecordingSessionDeps;

  beforeEach(() => {
    vi.clearAllMocks();
    deps = createMockDeps();
    handlers = createRecordingSessionHandlers(deps);
  });

  it('should reset coordinator state', async () => {
    // Why: Each recording starts with fresh coordinator state
    await handlers.handleStartRecording();
    expect(mockResetCoordinatorState).toHaveBeenCalled();
  });

  it('should clear GPS event visualizer', async () => {
    // Why: Previous recording markers must be cleared
    await handlers.handleStartRecording();
    expect(mockGpsEventVisualizer.clearAll).toHaveBeenCalled();
  });

  it('re-applies the gpsAlignmentMarkers opt-out AFTER clearAll (regression)', async () => {
    // Bug (2026-06-18): Enter-AR applies the operator's `gpsAlignmentMarkers`
    // opt-out via gpsEventVisualizer.setVisible(false), but handleStartRecording
    // then calls clearAll(), which resets the shared visualizer to its pristine
    // VISIBLE state (a replay-safety reset). Markers spawned by the live
    // store-subscriber during recording therefore reappeared despite the toggle
    // being OFF. The handler must re-assert the opt-out AFTER clearAll, or the
    // reset wins.
    const localDeps = createMockDeps({
      getRecordingOptions: () => ({
        ...defaultOptions,
        visualization: {
          ...defaultOptions.visualization,
          gpsAlignmentMarkers: false,
        },
      }),
    });
    const localHandlers = createRecordingSessionHandlers(localDeps);

    await localHandlers.handleStartRecording();

    expect(mockGpsEventVisualizer.setVisible).toHaveBeenCalledWith(false);
    // Crucially AFTER clearAll — otherwise clearAll's reset-to-visible wins and
    // the markers reappear (the exact reported symptom).
    const clearOrder =
      mockGpsEventVisualizer.clearAll.mock.invocationCallOrder[0];
    const setVisibleOrder =
      mockGpsEventVisualizer.setVisible.mock.invocationCallOrder[0];
    expect(setVisibleOrder).toBeGreaterThan(clearOrder);
  });

  it('re-applies the current gpsAlignmentMarkers value (visible) after clearAll', async () => {
    // Symmetry: with the toggle ON the re-assert is harmless (clearAll already
    // left markers visible) but keeps the visibility explicit and order-safe.
    await handlers.handleStartRecording();
    expect(mockGpsEventVisualizer.setVisible).toHaveBeenCalledWith(
      defaultOptions.visualization.gpsAlignmentMarkers
    );
  });

  it('resets the one store before the recording starts', async () => {
    // Why this test matters: each recording starts on a reset store, so it
    // saves what it saved with a store of its own: every slice outside the
    // keep-list starts empty, and startSession numbers its actions from 1.
    // A reset after startSession would wipe the recording it just started.
    const store = createMockStore();
    deps = createMockDeps({ getStore: () => store });
    await createRecordingSessionHandlers(deps).handleStartRecording();
    const types = vi
      .mocked(store.dispatch)
      .mock.calls.map(([action]) => action.type);
    expect(types.filter((t) => t === resetSlamAppState.type)).toHaveLength(1);
    expect(types.indexOf(resetSlamAppState.type)).toBeLessThan(
      types.indexOf('recording/startSession')
    );
  });

  it('should generate a session name from timestamp', async () => {
    // Why: Session names follow the recording-YYYY-MM-DD_HH-MM-SS format
    await handlers.handleStartRecording();
    expect(handlers.getCurrentSessionName()).toBe(
      'recording-2026-01-01_12-00-00'
    );
  });

  it('should call startStorageSession before dispatching actions', async () => {
    // Why: Storage must be initialized before any store actions are dispatched
    await handlers.handleStartRecording();
    expect(mockStartStorageSession).toHaveBeenCalledWith('TestScenario');
  });

  it('should wire store subscribers', async () => {
    // Why: Store subscribers drive UI updates and visualization
    await handlers.handleStartRecording();
    expect(mockWireStoreSubscribers).toHaveBeenCalled();
  });

  it('should pass a late-binding map overlay proxy to wireStoreSubscribers', async () => {
    // Why: The map overlay is created lazily (on button click) AFTER recording
    // starts. If the subscriber captures the initial null value, the overlay
    // never receives GPS updates in live mode. A proxy that calls
    // getMapOverlay() on each invocation ensures late-created overlays work.
    const mockOverlay = {
      setGpsPosition: vi.fn(),
      render: vi.fn<(data: MapData) => void>(),
    };
    // getMapOverlay returns null initially
    const getMapOverlay = vi.fn().mockReturnValue(null);
    deps = createMockDeps({ getMapOverlay });
    handlers = createRecordingSessionHandlers(deps);

    await handlers.handleStartRecording();

    // Extract the mapOverlay proxy passed to wireStoreSubscribers
    const wireCall = mockWireStoreSubscribers.mock.calls[0];
    const subscriberDeps = wireCall[1] as StoreSubscriberDeps;
    const mapProxy = subscriberDeps.mapOverlay as Required<
      NonNullable<StoreSubscriberDeps['mapOverlay']>
    >;

    // Proxy must be a non-null object (not the captured null)
    expect(mapProxy).not.toBeNull();
    expect(mapProxy).toBeDefined();

    const sampleMapData: MapData = {
      userPosition: { lat: 50, lng: 8 },
      rawGpsPath: [{ lat: 50, lng: 8 }],
      fusedPath: [],
      alignmentSnapshots: [],
    };

    // Calling proxy methods when overlay is null should be safe (no-op)
    expect(() => mapProxy.setGpsPosition(50, 8)).not.toThrow();
    expect(() => mapProxy.render(sampleMapData)).not.toThrow();

    // Now simulate the overlay being created (user tapped map button)
    getMapOverlay.mockReturnValue(mockOverlay);

    // Proxy should now forward calls to the real overlay
    mapProxy.setGpsPosition(51, 9);
    expect(mockOverlay.setGpsPosition).toHaveBeenCalledWith(51, 9);

    mapProxy.render(sampleMapData);
    expect(mockOverlay.render).toHaveBeenCalledWith(sampleMapData);
  });

  it('reports the late-bound map as hidden until it exists and is shown', async () => {
    // Why: the subscribers skip the per-GPS-tick map rebuild while the map is
    // hidden. The proxy must answer for the overlay as it is NOW: no overlay
    // yet or a hidden one means "hidden", so no work is done for it.
    const mockOverlay = {
      setGpsPosition: vi.fn(),
      render: vi.fn<(data: MapData) => void>(),
      isVisible: vi.fn().mockReturnValue(false),
    };
    const getMapOverlay = vi.fn().mockReturnValue(null);
    deps = createMockDeps({ getMapOverlay });
    handlers = createRecordingSessionHandlers(deps);
    await handlers.handleStartRecording();
    const subscriberDeps = mockWireStoreSubscribers.mock
      .calls[0]![1] as StoreSubscriberDeps;
    const isVisible = subscriberDeps.mapOverlay!.isVisible!;

    expect(isVisible()).toBe(false);
    getMapOverlay.mockReturnValue(mockOverlay);
    expect(isVisible()).toBe(false);
    mockOverlay.isVisible.mockReturnValue(true);
    expect(isVisible()).toBe(true);
  });

  it('refreshMap brings the map of the current recording up to date, and is safe without one', async () => {
    // Why: a map shown again after being hidden missed every GPS tick in
    // between; main asks the handlers to redraw it once, and that must reach
    // this recording's subscriptions (and be a no-op between recordings).
    expect(() => handlers.refreshMap()).not.toThrow();
    const refreshMap = vi.fn();
    mockWireStoreSubscribers.mockReturnValueOnce(
      Object.assign(vi.fn(), { refreshMap })
    );
    await handlers.handleStartRecording();

    handlers.refreshMap();

    expect(refreshMap).toHaveBeenCalledTimes(1);
  });

  it('should create write and capture failure trackers', async () => {
    // Why: Trackers monitor for write/capture failures during recording
    await handlers.handleStartRecording();
    expect(mockCreateWriteFailureTracker).toHaveBeenCalled();
    expect(mockCreateCaptureFailureTracker).toHaveBeenCalled();
  });

  it('should dispatch startSession action', async () => {
    // Why: Store must record session metadata
    const newStore = createMockStore();
    deps = createMockDeps({ getStore: () => newStore });
    handlers = createRecordingSessionHandlers(deps);
    await handlers.handleStartRecording();
    expect(newStore.dispatch).toHaveBeenCalled();
    expect(mockStartSession).toHaveBeenCalledWith(
      expect.objectContaining({
        contextTag: 'TestScenario',
        sessionName: 'recording-2026-01-01_12-00-00',
      })
    );
  });

  it('should start GPS watch with position handler', async () => {
    // Why: GPS tracking is the core recording capability
    await handlers.handleStartRecording();
    expect(mockStartGpsWatch).toHaveBeenCalled();
  });

  it('should start orientation watch', async () => {
    // Why: Device orientation data is recorded alongside GPS
    await handlers.handleStartRecording();
    expect(mockStartOrientationWatch).toHaveBeenCalled();
  });

  it('should start the AbsoluteOrientationSensor capture (independent north, Phase 1)', async () => {
    // Why: the GPS-independent magnetometer heading must be captured during the
    // recording so it pairs with each GPS event. Passive/no-op off
    // Chrome Android; the HUD status callback is wired so a field tester can
    // confirm capture is live.
    await handlers.handleStartRecording();
    expect(mockStartAbsoluteOrientationWatch).toHaveBeenCalled();
  });

  it('should enable beforeunload warning', async () => {
    // Why: Prevents accidental data loss during recording
    await handlers.handleStartRecording();
    expect(mockEnableBeforeUnloadWarning).toHaveBeenCalled();
  });

  it('should push recording screen state', async () => {
    // Why: Navigation state machine tracks current screen
    await handlers.handleStartRecording();
    expect(mockPushScreenState).toHaveBeenCalledWith('recording');
  });

  it('should show recording controls', async () => {
    // Why: UI must switch to recording mode
    await handlers.handleStartRecording();
    expect(mockShowRecordingControls).toHaveBeenCalled();
  });

  it('should update status with session name', async () => {
    // Why: HUD shows current recording name
    await handlers.handleStartRecording();
    expect(mockUpdateStatus).toHaveBeenCalledWith(
      expect.stringContaining('Recording:')
    );
  });

  it('should start image capture with the whole options section (no dropped knobs)', async () => {
    // Why: Image capture is controlled by user settings, and every tunable,
    // including resolutionDivisor, must reach the framework as one config
    // object. The recorder-only `enabled` gate is stripped before forwarding.
    const opts: RecordingOptions = {
      images: {
        enabled: true,
        intervalMs: 500,
        quality: 0.9,
        resolutionDivisor: 2,
        motionFilter: { ...DEFAULT_RECORDING_OPTIONS.images.motionFilter },
        qualityFilter: { ...DEFAULT_RECORDING_OPTIONS.images.qualityFilter },
      },
      depth: { enabled: false, intervalMs: 1000, gridSize: 3, rgb: true },
      arCrashIsolation: { ...DEFAULT_RECORDING_OPTIONS.arCrashIsolation },
      occupancy: { ...DEFAULT_RECORDING_OPTIONS.occupancy },
      frameTileDisplay: { ...DEFAULT_RECORDING_OPTIONS.frameTileDisplay },
      visualization: { ...DEFAULT_RECORDING_OPTIONS.visualization },
      qr: { ...DEFAULT_RECORDING_OPTIONS.qr },
      compassDebug: { ...DEFAULT_RECORDING_OPTIONS.compassDebug },
      arSpaceCorrection: { ...DEFAULT_RECORDING_OPTIONS.arSpaceCorrection },
      revisitCorrection: { ...DEFAULT_RECORDING_OPTIONS.revisitCorrection },
    };
    deps = createMockDeps({ getRecordingOptions: () => opts });
    handlers = createRecordingSessionHandlers(deps);
    await handlers.handleStartRecording();
    expect(mockStartImageCapture).toHaveBeenCalledWith({
      intervalMs: 500,
      quality: 0.9,
      resolutionDivisor: 2,
      // motionFilter AND qualityFilter must forward through the seam too (the
      // same "no dropped knobs" guarantee that resolutionDivisor pins) so the
      // gates the user toggled actually reach ImageCaptureManager.
      motionFilter: { ...DEFAULT_RECORDING_OPTIONS.images.motionFilter },
      qualityFilter: { ...DEFAULT_RECORDING_OPTIONS.images.qualityFilter },
    });
  });

  it('spawns + injects the off-thread quality analyzer only when qualityFilter is enabled', async () => {
    // Why: the blur/blackness gate is opt-in and worker-backed. When enabled the
    // recorder must create the analyzer and inject it via setImageQualityAnalyzer
    // BEFORE startImageCapture (the manager reads it on construction); when
    // disabled it must spawn no worker and clear the analyzer (so a previous
    // recording's worker can't leak in).
    const opts: RecordingOptions = {
      images: {
        enabled: true,
        intervalMs: 2000,
        quality: 0.7,
        resolutionDivisor: 1,
        motionFilter: { ...DEFAULT_RECORDING_OPTIONS.images.motionFilter },
        qualityFilter: {
          ...DEFAULT_RECORDING_OPTIONS.images.qualityFilter,
          enabled: true,
        },
      },
      depth: { enabled: false, intervalMs: 1000, gridSize: 3, rgb: true },
      arCrashIsolation: { ...DEFAULT_RECORDING_OPTIONS.arCrashIsolation },
      occupancy: { ...DEFAULT_RECORDING_OPTIONS.occupancy },
      frameTileDisplay: { ...DEFAULT_RECORDING_OPTIONS.frameTileDisplay },
      visualization: { ...DEFAULT_RECORDING_OPTIONS.visualization },
      qr: { ...DEFAULT_RECORDING_OPTIONS.qr },
      compassDebug: { ...DEFAULT_RECORDING_OPTIONS.compassDebug },
      arSpaceCorrection: { ...DEFAULT_RECORDING_OPTIONS.arSpaceCorrection },
      revisitCorrection: { ...DEFAULT_RECORDING_OPTIONS.revisitCorrection },
    };
    deps = createMockDeps({ getRecordingOptions: () => opts });
    handlers = createRecordingSessionHandlers(deps);
    await handlers.handleStartRecording();

    expect(mockCreateImageQualityAnalyzer).toHaveBeenCalledWith(
      opts.images.qualityFilter
    );
    // The injected analyzer forwards to the client and returns its verdict
    // unchanged; it also counts the verdict into the perf sample.
    const injected = mockSetImageQualityAnalyzer.mock.calls.at(-1)?.[0] as (
      frame: unknown
    ) => Promise<unknown>;
    mockImageQualityClientInstance.analyze.mockResolvedValueOnce({
      accept: false,
      reason: 'blurry',
    });
    await expect(injected({ frame: 1 })).resolves.toEqual({
      accept: false,
      reason: 'blurry',
    });
    expect(mockImageQualityClientInstance.analyze).toHaveBeenCalledWith({
      frame: 1,
    });
  });

  // Why: the perf samples' rejection counts come from this wrapper; a
  // verdict that did not reach the window would read as "nothing rejected".
  it('counts each quality verdict into the perf samples', async () => {
    const perf = fakePerfSamples();
    const opts: RecordingOptions = {
      ...defaultOptions,
      images: {
        ...defaultOptions.images,
        enabled: true,
        qualityFilter: {
          ...DEFAULT_RECORDING_OPTIONS.images.qualityFilter,
          enabled: true,
        },
      },
    };
    deps = createMockDeps({
      getRecordingOptions: () => opts,
      startPerfSamples: () => perf,
    });
    handlers = createRecordingSessionHandlers(deps);
    await handlers.handleStartRecording();
    const injected = mockSetImageQualityAnalyzer.mock.calls.at(-1)?.[0] as (
      frame: unknown
    ) => Promise<unknown>;
    await injected({ frame: 1 });

    expect(perf.qualityVerdict).toHaveBeenCalledWith({
      accept: true,
      reason: null,
    });
  });

  // Why: the perf samples go into the recording's own state, starting with
  // its first seconds; a note dispatched elsewhere never reaches the zip.
  it('starts the perf samples after startSession, writing notes into the recording', async () => {
    const perf = fakePerfSamples();
    const store = createMockStore();
    const startPerfSamples = vi.fn(
      (_dispatchNote: (note: DiagnosticNote) => void) => perf
    );
    deps = createMockDeps({
      getStore: () => store,
      startPerfSamples,
    });
    handlers = createRecordingSessionHandlers(deps);
    await handlers.handleStartRecording();

    expect(startPerfSamples).toHaveBeenCalledTimes(1);
    const dispatched = vi
      .mocked(store.dispatch)
      .mock.calls.map(([action]) => action.type);
    expect(dispatched).toContain('recording/startSession');
    const dispatchNote = startPerfSamples.mock.calls[0][0];
    dispatchNote({ kind: 'perf-sample', atMs: 1, detail: { frames: 0 } });
    expect(store.dispatch).toHaveBeenLastCalledWith({
      type: 'diagnostics/note',
      payload: { kind: 'perf-sample', atMs: 1, detail: { frames: 0 } },
    });
    expect(
      vi.mocked(store.dispatch).mock.invocationCallOrder[
        dispatched.indexOf('recording/startSession')
      ]
    ).toBeLessThan(startPerfSamples.mock.invocationCallOrder[0]!);
  });

  // Why: a perf-sample failure must cost the samples, never the recording.
  it('keeps recording when the perf samples cannot start', async () => {
    deps = createMockDeps({
      startPerfSamples: () => {
        throw new Error('no timers');
      },
    });
    handlers = createRecordingSessionHandlers(deps);
    await expect(handlers.handleStartRecording()).resolves.toBeUndefined();
    expect(handlers.getCurrentSessionName()).not.toBe('');
  });

  // Why: the revisit notes (config, stats, switches) belong to this
  // recording: started before startSession they would miss its zip. Each
  // dispatched switch also counts into the perf sample of its window.
  it('starts the revisit notes after startSession, counting switches into the perf samples', async () => {
    const perf = fakePerfSamples();
    const store = createMockStore();
    const startRevisitNotes = vi.fn(
      (
        _dispatchNote: (note: DiagnosticNote) => void,
        _onSwitchApplied: (applyMs: number) => void
      ) => ({ finish: vi.fn() })
    );
    deps = createMockDeps({
      getStore: () => store,
      startPerfSamples: () => perf,
      startRevisitNotes,
    });
    handlers = createRecordingSessionHandlers(deps);
    await handlers.handleStartRecording();

    expect(startRevisitNotes).toHaveBeenCalledTimes(1);
    const [dispatchNote, onSwitchApplied] = startRevisitNotes.mock.calls[0]!;
    dispatchNote({ kind: 'revisit-config', atMs: 1, detail: {} });
    expect(store.dispatch).toHaveBeenLastCalledWith({
      type: 'diagnostics/note',
      payload: { kind: 'revisit-config', atMs: 1, detail: {} },
    });
    const types = vi
      .mocked(store.dispatch)
      .mock.calls.map(([action]) => action.type);
    expect(
      vi.mocked(store.dispatch).mock.invocationCallOrder[
        types.indexOf('recording/startSession')
      ]
    ).toBeLessThan(startRevisitNotes.mock.invocationCallOrder[0]!);
    onSwitchApplied(4.2);
    expect(perf.revisitSwitch).toHaveBeenCalledWith(4.2);
  });

  // Why: a fix stamped far from the capture clock pairs with the wrong
  // pose; the perf sample must see every fix's gap as it arrives.
  it('reports each GPS fix time and its arrival to the perf samples', async () => {
    const perf = fakePerfSamples();
    deps = createMockDeps({ startPerfSamples: () => perf });
    handlers = createRecordingSessionHandlers(deps);
    await handlers.handleStartRecording();
    const onFix = mockStartGpsWatch.mock.calls.at(-1)?.[0] as (
      position: unknown
    ) => void;
    onFix({ timestamp: 1_234 });
    expect(perf.gpsFix).toHaveBeenCalledTimes(1);
    expect(perf.gpsFix.mock.calls[0]![0]).toBe(1_234);
    expect(typeof perf.gpsFix.mock.calls[0]![1]).toBe('number');
  });

  // Why: the device-info note names the device and build of THIS recording;
  // written before startSession or before the store reset, it would miss the zip.
  it('writes the device-info note once, after startSession, into the recording', async () => {
    const store = createMockStore();
    const recordDeviceInfo = vi.fn(
      (dispatchNote: (note: DiagnosticNote) => void) =>
        dispatchNote({ kind: 'device-info', atMs: 2, detail: { model: null } })
    );
    deps = createMockDeps({
      getStore: () => store,
      recordDeviceInfo,
    });
    handlers = createRecordingSessionHandlers(deps);
    await handlers.handleStartRecording();

    expect(recordDeviceInfo).toHaveBeenCalledTimes(1);
    const types = vi
      .mocked(store.dispatch)
      .mock.calls.map(([action]) => action.type);
    expect(types.filter((t) => t === 'diagnostics/note')).toHaveLength(1);
    expect(types.indexOf('recording/startSession')).toBeLessThan(
      types.indexOf('diagnostics/note')
    );
  });

  // Why: a device API that throws must cost the note, never the recording.
  it('keeps recording when the device-info note cannot be read', async () => {
    const startPerfSamples = vi.fn(() => null);
    deps = createMockDeps({
      recordDeviceInfo: () => {
        throw new Error('no navigator');
      },
      startPerfSamples,
    });
    handlers = createRecordingSessionHandlers(deps);
    await expect(handlers.handleStartRecording()).resolves.toBeUndefined();
    expect(startPerfSamples).toHaveBeenCalledTimes(1);
  });

  it('cleanupForNewRecording stops the live feeds too — captures, watches, analyzer worker (teardown parity with performStop)', async () => {
    // Why this test matters:
    // performStop was the only path that stopped captures/watches and disposed
    // the quality-gate worker; cleanupForNewRecording (the start-over path)
    // only cleared subscriptions and trackers, so a session
    // torn down through it left the camera/GPS feeds running and the worker
    // alive. Both paths now share stopLiveFeeds().
    const opts: RecordingOptions = {
      images: {
        enabled: true,
        intervalMs: 2000,
        quality: 0.7,
        resolutionDivisor: 1,
        motionFilter: { ...DEFAULT_RECORDING_OPTIONS.images.motionFilter },
        qualityFilter: {
          ...DEFAULT_RECORDING_OPTIONS.images.qualityFilter,
          enabled: true,
        },
      },
      depth: { enabled: true, intervalMs: 1000, gridSize: 3, rgb: true },
      arCrashIsolation: { ...DEFAULT_RECORDING_OPTIONS.arCrashIsolation },
      occupancy: { ...DEFAULT_RECORDING_OPTIONS.occupancy },
      frameTileDisplay: { ...DEFAULT_RECORDING_OPTIONS.frameTileDisplay },
      visualization: { ...DEFAULT_RECORDING_OPTIONS.visualization },
      qr: { ...DEFAULT_RECORDING_OPTIONS.qr },
      compassDebug: { ...DEFAULT_RECORDING_OPTIONS.compassDebug },
      arSpaceCorrection: { ...DEFAULT_RECORDING_OPTIONS.arSpaceCorrection },
      revisitCorrection: { ...DEFAULT_RECORDING_OPTIONS.revisitCorrection },
    };
    deps = createMockDeps({ getRecordingOptions: () => opts });
    handlers = createRecordingSessionHandlers(deps);
    await handlers.handleStartRecording();
    mockSetImageQualityAnalyzer.mockClear();

    handlers.cleanupForNewRecording();

    expect(mockStopImageCapture).toHaveBeenCalled();
    expect(mockStopDepthCapture).toHaveBeenCalled();
    expect(mockStopGpsWatch).toHaveBeenCalled();
    expect(mockImageQualityClientInstance.dispose).toHaveBeenCalledTimes(1);
    expect(mockSetImageQualityAnalyzer).toHaveBeenCalledWith(null);
  });

  it('disposes a still-live analyzer before spawning a new one (start-over-start must not leak the worker)', async () => {
    // Why this test matters: the start path claims "a
    // previous recording's worker can't leak into this one" but only re-set the
    // analyzer FUNCTION — the previous client OBJECT (owning a real Worker) was
    // overwritten undisposed. performStop() disposes it on the normal flow, but
    // a start that skips/races the stop must not orphan a live worker.
    const opts: RecordingOptions = {
      images: {
        enabled: true,
        intervalMs: 2000,
        quality: 0.7,
        resolutionDivisor: 1,
        motionFilter: { ...DEFAULT_RECORDING_OPTIONS.images.motionFilter },
        qualityFilter: {
          ...DEFAULT_RECORDING_OPTIONS.images.qualityFilter,
          enabled: true,
        },
      },
      depth: { enabled: false, intervalMs: 1000, gridSize: 3, rgb: true },
      arCrashIsolation: { ...DEFAULT_RECORDING_OPTIONS.arCrashIsolation },
      occupancy: { ...DEFAULT_RECORDING_OPTIONS.occupancy },
      frameTileDisplay: { ...DEFAULT_RECORDING_OPTIONS.frameTileDisplay },
      visualization: { ...DEFAULT_RECORDING_OPTIONS.visualization },
      qr: { ...DEFAULT_RECORDING_OPTIONS.qr },
      compassDebug: { ...DEFAULT_RECORDING_OPTIONS.compassDebug },
      arSpaceCorrection: { ...DEFAULT_RECORDING_OPTIONS.arSpaceCorrection },
      revisitCorrection: { ...DEFAULT_RECORDING_OPTIONS.revisitCorrection },
    };
    deps = createMockDeps({ getRecordingOptions: () => opts });
    handlers = createRecordingSessionHandlers(deps);

    await handlers.handleStartRecording();
    expect(mockImageQualityClientInstance.dispose).not.toHaveBeenCalled();
    await handlers.handleStartRecording(); // second start, no stop in between
    expect(mockImageQualityClientInstance.dispose).toHaveBeenCalledTimes(1);
    expect(mockCreateImageQualityAnalyzer).toHaveBeenCalledTimes(2);
  });

  it('continues recording (fails open) when the quality-gate worker cannot be created', async () => {
    // The analyzer's worker is constructed synchronously (`new Worker`). On a
    // locked-down deployment (e.g. CSP `worker-src 'none'`) that constructor can
    // throw. Previously the throw propagated out of handleStartRecording AFTER
    // the GPS/orientation/compass watches had already started, leaving a
    // half-initialized session (image capture never started, controls never
    // shown). The gate is optional and fail-open everywhere, so a worker-create
    // failure must disable the gate and let recording proceed.
    const opts: RecordingOptions = {
      images: {
        enabled: true,
        intervalMs: 2000,
        quality: 0.7,
        resolutionDivisor: 1,
        motionFilter: { ...DEFAULT_RECORDING_OPTIONS.images.motionFilter },
        qualityFilter: {
          ...DEFAULT_RECORDING_OPTIONS.images.qualityFilter,
          enabled: true,
        },
      },
      depth: { enabled: false, intervalMs: 1000, gridSize: 3, rgb: true },
      arCrashIsolation: { ...DEFAULT_RECORDING_OPTIONS.arCrashIsolation },
      occupancy: { ...DEFAULT_RECORDING_OPTIONS.occupancy },
      frameTileDisplay: { ...DEFAULT_RECORDING_OPTIONS.frameTileDisplay },
      visualization: { ...DEFAULT_RECORDING_OPTIONS.visualization },
      qr: { ...DEFAULT_RECORDING_OPTIONS.qr },
      compassDebug: { ...DEFAULT_RECORDING_OPTIONS.compassDebug },
      arSpaceCorrection: { ...DEFAULT_RECORDING_OPTIONS.arSpaceCorrection },
      revisitCorrection: { ...DEFAULT_RECORDING_OPTIONS.revisitCorrection },
    };
    deps = createMockDeps({ getRecordingOptions: () => opts });
    handlers = createRecordingSessionHandlers(deps);
    mockCreateImageQualityAnalyzer.mockImplementationOnce(() => {
      throw new Error('Worker blocked by CSP');
    });

    await expect(handlers.handleStartRecording()).resolves.toBeUndefined();

    // Gate disabled (cleared), but recording still proceeded to image capture.
    expect(mockSetImageQualityAnalyzer).toHaveBeenCalledWith(null);
    expect(mockStartImageCapture).toHaveBeenCalled();
  });

  it('disposes the quality analyzer and clears the callback on stop', async () => {
    const opts: RecordingOptions = {
      images: {
        enabled: true,
        intervalMs: 2000,
        quality: 0.7,
        resolutionDivisor: 1,
        motionFilter: { ...DEFAULT_RECORDING_OPTIONS.images.motionFilter },
        qualityFilter: {
          ...DEFAULT_RECORDING_OPTIONS.images.qualityFilter,
          enabled: true,
        },
      },
      depth: { enabled: false, intervalMs: 1000, gridSize: 3, rgb: true },
      arCrashIsolation: { ...DEFAULT_RECORDING_OPTIONS.arCrashIsolation },
      occupancy: { ...DEFAULT_RECORDING_OPTIONS.occupancy },
      frameTileDisplay: { ...DEFAULT_RECORDING_OPTIONS.frameTileDisplay },
      visualization: { ...DEFAULT_RECORDING_OPTIONS.visualization },
      qr: { ...DEFAULT_RECORDING_OPTIONS.qr },
      compassDebug: { ...DEFAULT_RECORDING_OPTIONS.compassDebug },
      arSpaceCorrection: { ...DEFAULT_RECORDING_OPTIONS.arSpaceCorrection },
      revisitCorrection: { ...DEFAULT_RECORDING_OPTIONS.revisitCorrection },
    };
    deps = createMockDeps({ getRecordingOptions: () => opts });
    handlers = createRecordingSessionHandlers(deps);
    await handlers.handleStartRecording();
    await handlers.handleStopRecording();

    expect(mockImageQualityClientInstance.dispose).toHaveBeenCalledTimes(1);
    // Cleared on stop (null), in addition to being set on start.
    expect(mockSetImageQualityAnalyzer).toHaveBeenCalledWith(null);
  });

  it('does NOT spawn the analyzer when qualityFilter is disabled, but still clears it', async () => {
    // Image capture ON but the quality gate OFF: no worker is spawned, and the
    // analyzer is explicitly cleared so a previous recording's worker can't
    // leak into this one.
    //
    // The gate is set off EXPLICITLY here. It used to be the shipped default
    // and this test spread the defaults; when the default flipped on
    // 2026-08-20 the test started asserting the opposite of its own name.
    // A test about "when X is off" should set X off.
    const opts: RecordingOptions = {
      images: {
        enabled: true,
        intervalMs: 2000,
        quality: 0.7,
        resolutionDivisor: 1,
        motionFilter: { ...DEFAULT_RECORDING_OPTIONS.images.motionFilter },
        qualityFilter: {
          ...DEFAULT_RECORDING_OPTIONS.images.qualityFilter,
          enabled: false,
        },
      },
      depth: { enabled: false, intervalMs: 1000, gridSize: 3, rgb: true },
      arCrashIsolation: { ...DEFAULT_RECORDING_OPTIONS.arCrashIsolation },
      occupancy: { ...DEFAULT_RECORDING_OPTIONS.occupancy },
      frameTileDisplay: { ...DEFAULT_RECORDING_OPTIONS.frameTileDisplay },
      visualization: { ...DEFAULT_RECORDING_OPTIONS.visualization },
      qr: { ...DEFAULT_RECORDING_OPTIONS.qr },
      compassDebug: { ...DEFAULT_RECORDING_OPTIONS.compassDebug },
      arSpaceCorrection: { ...DEFAULT_RECORDING_OPTIONS.arSpaceCorrection },
      revisitCorrection: { ...DEFAULT_RECORDING_OPTIONS.revisitCorrection },
    };
    deps = createMockDeps({ getRecordingOptions: () => opts });
    handlers = createRecordingSessionHandlers(deps);
    await handlers.handleStartRecording();

    expect(mockCreateImageQualityAnalyzer).not.toHaveBeenCalled();
    expect(mockSetImageQualityAnalyzer).toHaveBeenCalledWith(null);
  });

  it('should NOT start image capture when disabled in options', async () => {
    // Why: Respects user preference to disable image capture
    await handlers.handleStartRecording();
    expect(mockStartImageCapture).not.toHaveBeenCalled();
  });

  it('should start depth capture when enabled in options', async () => {
    // Why: Depth capture is controlled by user settings — and the user's
    // interval/grid/rgb values must actually reach the sampler. They were
    // dead knobs before startDepthCapture accepted a config, so this asserts
    // the exact values, not just the call. The rgb flag (voxel coloring) rides
    // the same forward-the-whole-section seam, so it reaches the sampler with
    // no seam edit.
    const opts: RecordingOptions = {
      images: {
        enabled: false,
        intervalMs: 1000,
        quality: 0.8,
        resolutionDivisor: 1,
        motionFilter: { ...DEFAULT_RECORDING_OPTIONS.images.motionFilter },
        qualityFilter: { ...DEFAULT_RECORDING_OPTIONS.images.qualityFilter },
      },
      depth: { enabled: true, intervalMs: 500, gridSize: 3, rgb: false },
      arCrashIsolation: { ...DEFAULT_RECORDING_OPTIONS.arCrashIsolation },
      occupancy: { ...DEFAULT_RECORDING_OPTIONS.occupancy },
      frameTileDisplay: { ...DEFAULT_RECORDING_OPTIONS.frameTileDisplay },
      visualization: { ...DEFAULT_RECORDING_OPTIONS.visualization },
      qr: { ...DEFAULT_RECORDING_OPTIONS.qr },
      compassDebug: { ...DEFAULT_RECORDING_OPTIONS.compassDebug },
      arSpaceCorrection: { ...DEFAULT_RECORDING_OPTIONS.arSpaceCorrection },
      revisitCorrection: { ...DEFAULT_RECORDING_OPTIONS.revisitCorrection },
    };
    deps = createMockDeps({ getRecordingOptions: () => opts });
    handlers = createRecordingSessionHandlers(deps);
    await handlers.handleStartRecording();
    expect(mockStartDepthCapture).toHaveBeenCalledWith({
      intervalMs: 500,
      gridSize: 3,
      rgb: false,
    });
  });

  it('should NOT start depth capture when disabled in options', async () => {
    // Why: Respects user preference to disable depth capture
    await handlers.handleStartRecording();
    expect(mockStartDepthCapture).not.toHaveBeenCalled();
  });

  it('should start SyncManager when save file handle is available', async () => {
    // Why: External ZIP backup runs during recording if user selected save location
    const fakeHandle = {} as FileSystemFileHandle;
    mockGetSaveFileHandle.mockReturnValue(fakeHandle);
    await handlers.handleStartRecording();
    expect(mockCreateSyncManager).toHaveBeenCalled();
    expect(mockSyncManagerInstance.start).toHaveBeenCalled();
  });

  // Why this test matters: keeping the picked file's handle goes to
  // IndexedDB, which can stall (a blocked upgrade, a busy disk). Start must
  // not wait for it: the handle only saves a later pick, and a recording
  // that never starts loses the walk.
  it('starts without waiting for the picked file handle to be kept', async () => {
    const stalled = vi
      .spyOn(pickedZipHandles, 'remember')
      .mockReturnValue(new Promise<void>(() => {}));
    mockGetSaveFileHandle.mockReturnValue({ name: 'picked.zip' });
    let started = false;
    void handlers.handleStartRecording().then(() => {
      started = true;
    });
    await vi.waitFor(() => expect(started).toBe(true));
    // Keyed like the recordings list (scenario and name), not by name.
    expect(stalled).toHaveBeenCalledWith(
      expect.stringMatching(/^scenarios\/TestScenario\/recording-/),
      {
        name: 'picked.zip',
      }
    );
    stalled.mockRestore();
    mockGetSaveFileHandle.mockReturnValue(null);
  });

  it('should NOT start SyncManager when no save file handle', async () => {
    // Why: OPFS-only storage mode doesn't need sync
    mockGetSaveFileHandle.mockReturnValue(null);
    await handlers.handleStartRecording();
    expect(mockCreateSyncManager).not.toHaveBeenCalled();
  });

  it('should unsubscribe previous store subscription before creating new one', async () => {
    // Why: Prevents orphan subscriptions from leaking
    // Start recording twice to create two subscriptions
    await handlers.handleStartRecording();
    const firstUnsubscribe = mockUnsubscribe;
    await handlers.handleStartRecording();
    expect(firstUnsubscribe).toHaveBeenCalled();
  });

  it('should abort and show error when storage session fails', async () => {
    // Why: If storage init fails, recording cannot proceed
    mockStartStorageSession.mockRejectedValueOnce(new Error('OPFS error'));
    await handlers.handleStartRecording();
    expect(mockShowError).toHaveBeenCalledWith(
      expect.stringContaining('Failed to create session folder')
    );
    // Should NOT proceed to start GPS etc.
    expect(mockStartGpsWatch).not.toHaveBeenCalled();
  });

  // Why: a collector left open by a start that never got its folder would
  // keep growing with every later log line of the tab.
  it('closes the session log when the folder cannot be created', async () => {
    const { listenerCountForTesting } =
      (await import('gps-plus-slam-app-framework/utils/logger')) as unknown as {
        listenerCountForTesting: () => number;
      };
    const before = listenerCountForTesting();
    mockStartStorageSession.mockRejectedValueOnce(new Error('OPFS error'));
    await handlers.handleStartRecording();
    expect(listenerCountForTesting()).toBe(before);
  });

  // Why: a step after the perf samples started can still throw; the
  // samples' 10 s timer would then keep writing into a recording that never
  // started, and the session log would stay open as above.
  it('finishes the perf samples and closes the session log when a later step throws', async () => {
    const { listenerCountForTesting } =
      (await import('gps-plus-slam-app-framework/utils/logger')) as unknown as {
        listenerCountForTesting: () => number;
      };
    const before = listenerCountForTesting();
    const perf = fakePerfSamples();
    const revisit = { finish: vi.fn() };
    deps = createMockDeps({
      startPerfSamples: () => perf,
      startRevisitNotes: () => revisit,
    });
    handlers = createRecordingSessionHandlers(deps);
    mockStartGpsWatch.mockImplementationOnce(() => {
      throw new Error('watch failed');
    });

    await expect(handlers.handleStartRecording()).rejects.toThrow(
      'watch failed'
    );
    expect(perf.finish).toHaveBeenCalledTimes(1);
    expect(revisit.finish).toHaveBeenCalledTimes(1);
    expect(handlers.getPerfSampleWindow()).toBeNull();
    expect(listenerCountForTesting()).toBe(before);
  });

  // Why: a double tap on Start would run two starts at once: the second
  // would replace the first's session name, store and watches, and a late
  // failure of either would close the session log of the one that runs.
  // A second start while the first is in flight does nothing.
  it('ignores a second start while the first is in flight', async () => {
    const { listenerCountForTesting } =
      (await import('gps-plus-slam-app-framework/utils/logger')) as unknown as {
        listenerCountForTesting: () => number;
      };
    const before = listenerCountForTesting();
    const perfs = [fakePerfSamples(), fakePerfSamples()];
    let made = 0;
    deps = createMockDeps({ startPerfSamples: () => perfs[made++]! });
    handlers = createRecordingSessionHandlers(deps);
    let openFirstFolder: () => void = () => {};
    mockStartStorageSession.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          openFirstFolder = resolve;
        })
    );

    const first = handlers.handleStartRecording();
    await handlers.handleStartRecording();
    openFirstFolder();
    await first;

    expect(mockStartStorageSession).toHaveBeenCalledTimes(1);
    expect(made).toBe(1);
    expect(handlers.getPerfSampleWindow()).toBe(perfs[0]);
    expect(perfs[0]!.finish).not.toHaveBeenCalled();
    expect(listenerCountForTesting()).toBe(before + 1);

    await handlers.handleStopRecording();
    const options = mockExportSessionAsZip.mock.calls.at(-1)?.[2] as
      | {
          contributors?: Array<{
            subdir: string;
            contribute: (
              addFile: (name: string, blob: Blob) => Promise<void>
            ) => Promise<number>;
          }>;
        }
      | undefined;
    const logContributor = options?.contributors?.find(
      (c) => c.subdir === 'diagnostics'
    );
    expect(logContributor).toBeDefined();
    const files: Array<[string, Blob]> = [];
    await logContributor!.contribute((name, blob) => {
      files.push([name, blob]);
      return Promise.resolve();
    });
    expect(files.map(([name]) => name)).toEqual(['logs.txt']);
    const written = await files[0]![1].text();
    expect(written.match(/Start recording$/gm)).toHaveLength(1);
    expect(written).toContain(
      'Start recording already in progress, ignoring duplicate request'
    );

    handlers.cleanupForNewRecording();
    expect(listenerCountForTesting()).toBe(before);
  });

  it('should include session notes in startSession dispatch', async () => {
    // Why: User notes must be persisted in session metadata
    deps = createMockDeps({ getSessionNotes: () => 'My test notes' });
    handlers = createRecordingSessionHandlers(deps);
    await handlers.handleStartRecording();
    expect(mockStartSession).toHaveBeenCalledWith(
      expect.objectContaining({ notes: 'My test notes' })
    );
  });

  it('should use Default Scenario when scenario name is empty', async () => {
    // Why: Fallback for unset scenario name — store has empty currentScenarioName
    const emptyScenarioStore = createMockStore();
    vi.mocked(emptyScenarioStore.getState).mockReturnValue({
      ...emptyScenarioStore.getState(),
      scenario: {
        ...emptyScenarioStore.getState().scenario,
        currentScenarioName: '',
      },
    });
    deps = createMockDeps({ getStore: () => emptyScenarioStore });
    handlers = createRecordingSessionHandlers(deps);
    await handlers.handleStartRecording();
    expect(mockStartStorageSession).toHaveBeenCalledWith('Default Scenario');
  });

  it('files the recording under the scenario the store holds', async () => {
    // Why: the dropdown dispatches setCurrentScenarioName on the store, and
    // the reset at Start keeps the scenario slice. The scenario is read
    // after the reset, so a recording is filed under the dropdown's choice,
    // never under 'Default Scenario'.
    const store = createMockStore();
    vi.mocked(store.getState).mockReturnValue({
      ...store.getState(),
      scenario: {
        ...store.getState().scenario,
        currentScenarioName: 'Paris',
      },
    });
    deps = createMockDeps({ getStore: () => store });
    handlers = createRecordingSessionHandlers(deps);

    await handlers.handleStartRecording();

    // Storage session and startSession action should both use 'Paris'
    expect(mockStartStorageSession).toHaveBeenCalledWith('Paris');
    expect(mockStartSession).toHaveBeenCalledWith(
      expect.objectContaining({ contextTag: 'Paris' })
    );
  });
});

describe('handleStopRecording', () => {
  let handlers: RecordingSessionHandlers;
  let deps: RecordingSessionDeps;
  let mockStore: RecorderStore;

  beforeEach(async () => {
    vi.clearAllMocks();
    mockStore = createMockStore();
    deps = createMockDeps({
      getStore: () => mockStore,
    });
    handlers = createRecordingSessionHandlers(deps);
    // Start a recording first so there's state to clean up
    await handlers.handleStartRecording();
    vi.clearAllMocks();
  });

  /** The store's packaging state (the mock store runs the real reducer). */
  const packaging = () => selectSessionExport(mockStore.getState()).packaging;

  // Why: the last perf window (all of a recording under 10 s) is written
  // at Stop; written after the action writes drain, it would miss the zip.
  it('finishes the perf samples before the action writes drain', async () => {
    const perf = fakePerfSamples();
    const revisit = { finish: vi.fn() };
    deps = createMockDeps({
      getStore: () => mockStore,
      startPerfSamples: () => perf,
      startRevisitNotes: () => revisit,
    });
    handlers = createRecordingSessionHandlers(deps);
    await handlers.handleStartRecording();
    await handlers.handleStopRecording();

    expect(perf.finish).toHaveBeenCalledTimes(1);
    expect(perf.finish.mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(mockStore.flushPendingActionWrites).mock.invocationCallOrder[0]!
    );
    // The revisit notes too (a switch in its last second, the last stats).
    expect(revisit.finish).toHaveBeenCalledTimes(1);
    expect(revisit.finish.mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(mockStore.flushPendingActionWrites).mock.invocationCallOrder[0]!
    );
  });

  // Why: the occluder lives until AR exit, so its last mesh summary would
  // reach the session log only after packaging had read it. Stop writes it
  // once AR has ended (no frame can open a new window after that) and
  // before packaging builds the zip.
  it('flushes the open occluder mesh log after AR ends and before packaging', async () => {
    mockGetSaveFileHandle.mockReturnValue(null);
    await handlers.handleStopRecording();

    expect(mockFlushOccluderMeshLogs).toHaveBeenCalledTimes(1);
    const flushAt = mockFlushOccluderMeshLogs.mock.invocationCallOrder[0]!;
    expect(
      vi.mocked(deps.endArSession).mock.invocationCallOrder[0]
    ).toBeLessThan(flushAt);
    expect(flushAt).toBeLessThan(
      mockExportSessionAsZip.mock.invocationCallOrder[0]!
    );
  });

  // Why: diagnostics/logs.txt is written while the zip builds in the
  // background after Stop; the collector must stay open from Start through
  // Stop (so a retry also gets logs.txt) and close when the summary is left.
  it('keeps the session log from Start until the summary is left and writes diagnostics/logs.txt', async () => {
    const { listenerCountForTesting } =
      (await import('gps-plus-slam-app-framework/utils/logger')) as unknown as {
        listenerCountForTesting: () => number;
      };
    const before = listenerCountForTesting();
    handlers = createRecordingSessionHandlers(deps);
    await handlers.handleStartRecording();
    expect(listenerCountForTesting()).toBe(before + 1);

    await handlers.handleStopRecording();
    createLogger('AfterStop').info('a packaging event after the stop');
    const options = mockExportSessionAsZip.mock.calls.at(-1)?.[2] as
      | {
          contributors?: Array<{
            subdir: string;
            contribute: (
              addFile: (name: string, blob: Blob) => Promise<void>
            ) => Promise<number>;
          }>;
        }
      | undefined;
    const logContributor = options?.contributors?.find(
      (c) => c.subdir === 'diagnostics'
    );
    expect(logContributor).toBeDefined();
    const files: Array<[string, Blob]> = [];
    await logContributor!.contribute((name, blob) => {
      files.push([name, blob]);
      return Promise.resolve();
    });
    expect(files.map(([name]) => name)).toEqual(['logs.txt']);
    const written = await files[0]![1].text();
    expect(written).toContain('Start recording');
    expect(written).toContain('a packaging event after the stop');

    handlers.cleanupForNewRecording();
    expect(listenerCountForTesting()).toBe(before);
  });

  // Why: a collector that is never unsubscribed keeps every later log line
  // of the tab in memory and keeps collecting after its session ended.
  it('closes the old session log at a second Start and when the summary is left', async () => {
    const { listenerCountForTesting } =
      (await import('gps-plus-slam-app-framework/utils/logger')) as unknown as {
        listenerCountForTesting: () => number;
      };
    const before = listenerCountForTesting();
    handlers = createRecordingSessionHandlers(deps);
    await handlers.handleStartRecording();
    expect(listenerCountForTesting()).toBe(before + 1);
    createLogger('First').info('a line of the first session');
    await handlers.handleStopRecording();

    await handlers.handleStartRecording();
    expect(listenerCountForTesting()).toBe(before + 1);

    handlers.cleanupForNewRecording();
    expect(listenerCountForTesting()).toBe(before);
    createLogger('AfterCleanup').info('a line nobody collects');
  });

  // Why: the frame feed and the QR capture hook read the window through
  // this getter; it must be the window Start created, and null after Stop
  // so the frame callback stops reading render stats between recordings.
  it('exposes the perf sample window from Start until Stop', async () => {
    const perf = {
      frame: vi.fn(),
      qrCapture: vi.fn(),
      depthSample: vi.fn(),
      revisitSwitch: vi.fn(),
      gpsFix: vi.fn(),
      qualityVerdict: vi.fn(),
      finish: vi.fn(),
    };
    handlers = createRecordingSessionHandlers({
      ...deps,
      startPerfSamples: () => perf,
    });
    expect(handlers.getPerfSampleWindow()).toBeNull();
    await handlers.handleStartRecording();
    expect(handlers.getPerfSampleWindow()).toBe(perf);
    await handlers.handleStopRecording();
    expect(handlers.getPerfSampleWindow()).toBeNull();
  });

  // Why: a recording must be offered again even when the page dies while it
  // records or in the first part of Stop, so it is listed the moment its
  // folder exists, not only at Stop.
  it('lists the recording as soon as its folder exists', async () => {
    await handlers.handleStartRecording();
    expect(mockPendingExportStore.add).toHaveBeenCalledWith(
      expect.objectContaining({
        sessionName: handlers.getCurrentSessionName(),
        scenarioName: expect.any(String),
      })
    );
  });

  // Why: the Stop-time note refreshes the entry with the end time; it must
  // land before the summary appears (and so before packaging starts).
  it('lists the recording again at Stop before the summary shows', async () => {
    await handlers.handleStartRecording();
    const name = handlers.getCurrentSessionName();
    mockPendingExportStore.add.mockClear();
    await handlers.handleStopRecording();
    expect(mockPendingExportStore.add).toHaveBeenCalledWith(
      expect.objectContaining({ sessionName: name })
    );
    expect(
      mockPendingExportStore.add.mock.invocationCallOrder[0]!
    ).toBeLessThan(mockShowSessionSummary.mock.invocationCallOrder[0]!);
  });

  // Why: a zip that only lives in this page is lost with the page (Android
  // discards a backgrounded tab holding a large Blob). Packaging alone must
  // neither take the recording off the list nor lift the leave warning.
  it('keeps the recording listed and the warning on when the zip is ready but not shared', async () => {
    await handlers.handleStopRecording();
    await vi.waitFor(() => expect(packaging()).toBe('ready'));
    expect(mockPendingExportStore.remove).not.toHaveBeenCalled();
    expect(mockDisableBeforeUnloadWarning).not.toHaveBeenCalled();
  });

  // Why: only a zip that left the page releases the recording; a cancelled
  // share keeps it listed and guarded for the next tap.
  it('lifts the warning on a delivered share, not on a cancelled one, and never releases', async () => {
    const zip = new Blob(['zip-bytes']);
    mockExportSessionAsZip.mockResolvedValueOnce({ blob: zip, fileCount: 2 });
    await handlers.handleStopRecording();
    await vi.waitFor(() => expect(packaging()).toBe('ready'));

    mockShareSessionZip.mockResolvedValueOnce(false);
    await handlers.handleSharePressed();
    expect(mockShareSessionZip).toHaveBeenCalledWith(zip, expect.any(String));
    expect(mockPendingExportStore.remove).not.toHaveBeenCalled();
    expect(mockDisableBeforeUnloadWarning).not.toHaveBeenCalled();

    expect(selectSessionExport(mockStore.getState()).delivered).toBe(false);

    mockShareSessionZip.mockResolvedValueOnce(true);
    await handlers.handleSharePressed();
    // A delivered share lifts the warning and deletes nothing: the
    // recording stays listed with its browser copy.
    expect(mockPendingExportStore.remove).not.toHaveBeenCalled();
    expect(mockReleaseRecordingFolder).not.toHaveBeenCalled();
    expect(mockDisableBeforeUnloadWarning).toHaveBeenCalledTimes(1);
    expect(selectSessionExport(mockStore.getState())).toMatchObject({
      delivered: true,
      shared: true,
    });
  });

  // Why: on desktop the zip is written to the picked save file; the
  // recording is released with the proof of that write (the bytes, the
  // size read back, the folder's file count before), and the release
  // itself decides whether the proof holds.
  it('releases the recording with the proof of the write to the picked save file', async () => {
    mockGetSaveFileHandle.mockReturnValue({
      name: 'picked.zip',
      getFile: () => Promise.resolve({ size: 9 }),
    });
    mockSyncToExternalZip.mockResolvedValueOnce({
      blob: new Blob(['zip-bytes']),
      fileCount: 2,
    });
    await handlers.handleStopRecording();
    const name = handlers.getCurrentSessionName();
    await vi.waitFor(() =>
      expect(mockReleaseRecordingFolder).toHaveBeenCalledWith(
        { scenarioName: expect.any(String), sessionName: name },
        { kind: 'verified-write', bytes: 9, sizeReadBack: 9, filesInZip: 3 }
      )
    );
    expect(mockSyncToExternalZip).toHaveBeenCalled();
    expect(mockDisableBeforeUnloadWarning).toHaveBeenCalledTimes(1);
    expect(selectSessionExport(mockStore.getState())).toMatchObject({
      delivered: true,
      shared: false,
    });
    mockGetSaveFileHandle.mockReturnValue(null);
  });

  // Why: the splat page gets its copy only of a zip that was read back whole,
  // and the browser copy must go by its own rule, whatever becomes of that.
  describe('with a scan for a splat', () => {
    const handOverScan = vi.fn();
    const zip = new Blob(['zip-bytes']);
    async function stopWith(file: object | null) {
      handlers = createRecordingSessionHandlers({ ...deps, handOverScan });
      await handlers.handleStartRecording();
      mockGetSaveFileHandle.mockReturnValue(
        file && { name: 'p.zip', getFile: () => Promise.resolve(file) }
      );
      const build = file ? mockSyncToExternalZip : mockExportSessionAsZip;
      build.mockResolvedValueOnce({ blob: zip, fileCount: 2 });
      await handlers.handleStopRecording();
      await vi.waitFor(() => expect(packaging()).toBe('ready'));
    }
    beforeEach(() => vi.clearAllMocks());
    afterEach(() => {
      mockGetSaveFileHandle.mockReturnValue(null);
    });

    it('hands the written zip over with what came of the release', async () => {
      mockReleaseRecordingFolder.mockResolvedValueOnce({ kind: 'released' });
      await stopWith({ size: 9, lastModified: 7 });
      expect(mockReleaseRecordingFolder).toHaveBeenCalledOnce();
      expect(handOverScan).toHaveBeenCalledOnce();
      const [written, released] = handOverScan.mock.calls[0]!;
      expect(written).toMatchObject({ size: 9, blob: zip });
      await expect(released).resolves.toEqual({ kind: 'released' });
    });

    // Why: a file that is not proven whole must not count as saved on the end
    // page, or the person would leave without a second copy.
    it.each([
      ['released', false],
      ['refused', true],
    ])('notes a doubt only when the release was %s', async (kind, doubted) => {
      mockReleaseRecordingFolder.mockResolvedValueOnce({
        kind,
        reason: 'unproven',
      });
      await stopWith({ size: 9, lastModified: 7 });
      await new Promise((resolve) => setTimeout(resolve));
      const { sessionExport } = deps.getStore().getState();
      expect(sessionExport).toMatchObject({ delivered: true, doubted });
    });

    it.each([
      ['another size was read back', { size: 8, lastModified: 7 }],
      ['no file was chosen', null],
    ])('hands nothing over when %s', async (_what, file) => {
      await stopWith(file);
      expect(handOverScan).not.toHaveBeenCalled();
    });

    // Why: Retry builds the zip in a second job. Without the hand-over there,
    // a scan whose first try failed would never get its way on.
    it('hands the zip over that a Retry has built', async () => {
      const file = { size: 9, lastModified: 7 };
      mockSyncToExternalZip.mockRejectedValueOnce(new Error('disk full'));
      handlers = createRecordingSessionHandlers({ ...deps, handOverScan });
      await handlers.handleStartRecording();
      mockGetSaveFileHandle.mockReturnValue({
        name: 'p.zip',
        getFile: () => Promise.resolve(file),
      });
      await handlers.handleStopRecording();
      await vi.waitFor(() => expect(packaging()).toBe('failed'));
      expect(handOverScan).not.toHaveBeenCalled();

      mockSyncToExternalZip.mockResolvedValueOnce({ blob: zip, fileCount: 2 });
      await handlers.handleSharePressed();
      await vi.waitFor(() => expect(packaging()).toBe('ready'));
      expect(handOverScan).toHaveBeenCalledOnce();
      expect(handOverScan.mock.calls[0]![0]).toMatchObject({ blob: zip });
    });
  });

  // Why: the photo positions are written into the same file a second time.
  // Between the two writes the browser copy is what a damaged zip is made
  // whole from, so its release has to wait for the end of that job.
  describe('with the exact photo positions switched on', () => {
    const handOverScan = vi.fn();
    const job = { skip: vi.fn(), end: vi.fn(), settled: Promise.resolve() };
    /** Ends the job of the test. */
    let settle = (): void => {};
    const startPhotoPositions = vi.fn((_: PhotoPositionsRequest) => ({
      ...job,
    }));
    const zip = new Blob(['zip-bytes']);
    const picked = (file: object) => ({
      name: 'picked.zip',
      getFile: () => Promise.resolve(file),
    });

    async function stopWith(handle: object | null) {
      handlers = createRecordingSessionHandlers({
        ...deps,
        startPhotoPositions,
        handOverScan,
      });
      await handlers.handleStartRecording();
      mockGetSaveFileHandle.mockReturnValue(handle);
      const build =
        handle === null ? mockExportSessionAsZip : mockSyncToExternalZip;
      build.mockResolvedValueOnce({ blob: zip, fileCount: 2 });
      await handlers.handleStopRecording();
      await vi.waitFor(() => expect(packaging()).toBe('ready'));
      return handlers.getCurrentSessionName();
    }

    beforeEach(() => {
      vi.clearAllMocks();
      job.settled = new Promise<void>((resolve) => {
        settle = resolve;
      });
    });
    afterEach(() => {
      mockGetSaveFileHandle.mockReturnValue(null);
    });

    // Why: the splat page must get the zip as it is at the end, and never one
    // whose release the job did not ask for: that one may not be whole.
    it('hands over the zip with the positions in it, after the job', async () => {
      mockReleaseRecordingFolder.mockResolvedValueOnce({ kind: 'released' });
      const handle = picked({ size: 9, lastModified: 7 });
      await stopWith(handle);
      const request = startPhotoPositions.mock.calls[0]![0];
      const extended = new File(['zip-bytes, positions'], 'picked.zip');
      request.onAdded(extended, 3);
      await request.release(extended.size);
      expect(handOverScan).not.toHaveBeenCalled();
      settle();
      await vi.waitFor(() => expect(handOverScan).toHaveBeenCalledOnce());
      const [written, released] = handOverScan.mock.calls[0]!;
      expect(written).toMatchObject({
        handle,
        blob: extended,
        size: extended.size,
      });
      await expect(released).resolves.toEqual({ kind: 'released' });
    });

    it('hands nothing over when the job ended without the release', async () => {
      await stopWith(picked({ size: 9, lastModified: 7 }));
      settle();
      await new Promise((resolve) => setTimeout(resolve));
      expect(handOverScan).not.toHaveBeenCalled();
    });

    // Why: the summary may be left while the job ends. Its zip is then
    // nobody's, and must not be offered on the next recording's page.
    it('hands nothing over once the recording was left', async () => {
      mockReleaseRecordingFolder.mockResolvedValueOnce({ kind: 'released' });
      await stopWith(picked({ size: 9, lastModified: 7 }));
      await startPhotoPositions.mock.calls[0]![0].release(9);
      handlers.cleanupForNewRecording();
      settle();
      await new Promise((resolve) => setTimeout(resolve));
      expect(handOverScan).not.toHaveBeenCalled();
    });

    // Why: the 3D view opens exactly the recording on the page, or nothing.
    it('gives the kept zip only for the recording it belongs to', async () => {
      const name = await stopWith(picked({ size: 9, lastModified: 7 }));
      expect(handlers.keptZipOf(name)).toBe(zip);
      expect(handlers.keptZipOf('another')).toBeNull();
      handlers.cleanupForNewRecording();
      expect(handlers.keptZipOf(name)).toBeNull();
    });

    it('starts them on the written zip and holds the release back until they say so', async () => {
      const handle = picked({ size: 9, lastModified: 77 });
      const sessionName = await stopWith(handle);
      const request = startPhotoPositions.mock.calls[0]?.[0];
      expect(request).toMatchObject({
        sessionName,
        zip: { handle, size: 9, lastModified: 77, blob: zip },
      });
      expect(mockReleaseRecordingFolder).not.toHaveBeenCalled();
      // The zip is in the file: closing the page asks nothing, as before.
      expect(mockDisableBeforeUnloadWarning).toHaveBeenCalledTimes(1);
      expect(selectSessionExport(mockStore.getState()).delivered).toBe(true);

      await request?.release(12);
      expect(mockReleaseRecordingFolder).toHaveBeenCalledExactlyOnceWith(
        { scenarioName: expect.any(String), sessionName },
        {
          kind: 'verified-write',
          bytes: 12,
          sizeReadBack: 12,
          filesInZip: 3,
          // The job read it all back, so the release need not do it again.
          zip: 'compared',
        }
      );
      // By now another recording may run, and its warning must stay.
      expect(mockDisableBeforeUnloadWarning).toHaveBeenCalledTimes(1);
    });

    // Why: a zip that is not known to be whole is nothing to add to, and its
    // recording must be offered again as before.
    it.each([
      ['another size was read back', picked({ size: 8, lastModified: 77 })],
      [
        'the file cannot be read back',
        { name: 'p.zip', getFile: () => Promise.reject(new Error('gone')) },
      ],
    ])('starts none when %s', async (_what, handle) => {
      await stopWith(handle);
      expect(startPhotoPositions).not.toHaveBeenCalled();
      // As without the switch: the release decides, and refuses this proof.
      expect(mockReleaseRecordingFolder).toHaveBeenCalledOnce();
    });

    it('starts none without a chosen file', async () => {
      await stopWith(null);
      expect(startPhotoPositions).not.toHaveBeenCalled();
      expect(mockReleaseRecordingFolder).not.toHaveBeenCalled();
    });

    // Why: Share needs the tap, so nothing may be waited for before it.
    it('ends them on Share, before the zip is shared', async () => {
      await stopWith(picked({ size: 9, lastModified: 77 }));
      const shared = handlers.handleSharePressed();
      expect(job.end).toHaveBeenCalledOnce();
      expect(mockShareSessionZip).toHaveBeenCalledWith(zip, expect.any(String));
      await shared;
    });

    it('shares the file from the disk once they are in it', async () => {
      await stopWith(picked({ size: 9, lastModified: 77 }));
      const file = new File(['zip-bytes-and-more'], 'picked.zip');
      startPhotoPositions.mock.calls[0]?.[0].onAdded(file, 3);
      expect(selectSessionExport(mockStore.getState())).toMatchObject({
        zipSizeBytes: file.size,
        zipFileCount: 3,
      });
      await handlers.handleSharePressed();
      expect(mockShareSessionZip).toHaveBeenCalledWith(
        file,
        expect.any(String)
      );
    });

    it('shares nothing while the zip is written', async () => {
      await stopWith(picked({ size: 9, lastModified: 77 }));
      const state = mockStore.getState();
      vi.mocked(mockStore.getState).mockReturnValue({
        ...state,
        photoPositions: { ...selectPhotoPositions({}), phase: 'saving' },
      });
      await handlers.handleSharePressed();
      expect(mockShareSessionZip).not.toHaveBeenCalled();
      expect(job.end).not.toHaveBeenCalled();
    });

    // Why: the setup screen asks about every recording the browser still
    // holds; without the wait it asks about one that is safe in its zip. A
    // storage that hangs must not keep the person either.
    it('waits for the browser copy to be dealt with, but not for ever', async () => {
      await stopWith(picked({ size: 9, lastModified: 77 }));
      const gone = vi.fn();
      vi.useFakeTimers();
      void handlers.endPhotoPositions().then(gone);
      await vi.advanceTimersByTimeAsync(2900);
      expect(gone).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(200);
      expect(gone).toHaveBeenCalledOnce();
      settle();
      await handlers.endPhotoPositions();
      vi.useRealTimers();
    });

    // Why: the job holds the zip of Stop in memory, hundreds of megabytes
    // beside the file the page shares from then on.
    it('lets go of the job once it is over', async () => {
      await stopWith(picked({ size: 9, lastModified: 77 }));
      handlers.skipPhotoPositions();
      expect(job.skip).toHaveBeenCalledOnce();
      settle();
      await job.settled;
      handlers.skipPhotoPositions();
      expect(job.skip).toHaveBeenCalledOnce();
    });

    // Why: they are kept for this recording, under the names its release and
    // its completion look for.
    it('keeps what only the zip has for this recording', async () => {
      const sessionName = await stopWith(picked({ size: 9, lastModified: 77 }));
      const inDoubt = { inDoubt: true };
      await startPhotoPositions.mock.calls[0]?.[0].keepZipOnly(zip, inDoubt);
      expect(mockKeepZipOnly).toHaveBeenCalledExactlyOnceWith(
        { scenarioName: expect.any(String), sessionName },
        zip,
        inDoubt
      );
    });

    it('ends them for a new recording and with the page, and passes on Skip', async () => {
      await stopWith(picked({ size: 9, lastModified: 77 }));
      handlers.skipPhotoPositions();
      expect(job.skip).toHaveBeenCalledOnce();
      void handlers.endPhotoPositions();
      expect(job.end).toHaveBeenCalledTimes(1);
      handlers.cleanupForNewRecording();
      expect(job.end).toHaveBeenCalledTimes(2);
      // The next recording has none of its own yet.
      handlers.skipPhotoPositions();
      expect(job.skip).toHaveBeenCalledOnce();
    });
  });

  // Why: the async-ui failure path - a failed zip is shown where the user
  // can see it (a toast; the HUD status line sits under the summary), and
  // the recording stays listed and guarded.
  it('shows the packaging failure as a toast and keeps the recording listed', async () => {
    mockExportSessionAsZip.mockRejectedValueOnce(new Error('quota exceeded'));
    await handlers.handleStopRecording();
    await vi.waitFor(() =>
      expect(mockShowToast).toHaveBeenCalledWith(
        expect.stringContaining('quota exceeded'),
        expect.objectContaining({ severity: 'error' })
      )
    );
    expect(packaging()).toBe('failed');
    expect(mockPendingExportStore.remove).not.toHaveBeenCalled();
    expect(mockDisableBeforeUnloadWarning).not.toHaveBeenCalled();
  });

  // Why: a failed list note is shown as a toast over the summary, but the
  // recording's files are saved, so the summary still appears.
  it('shows a failed list note as a toast and still shows the summary', async () => {
    mockPendingExportStore.add.mockRejectedValueOnce(new Error('no opfs'));
    await handlers.handleStopRecording();
    expect(mockShowToast).toHaveBeenCalledWith(
      expect.stringContaining('recovery list'),
      expect.objectContaining({ severity: 'error' })
    );
    expect(mockShowSessionSummary).toHaveBeenCalled();
  });

  // Why: the stop-phase order that keeps the recording whole: frames and
  // actions drained and session.json written before AR ends, endSession
  // dispatched (and drained) before the zip lists the folder, so the zip
  // holds the session's own end.
  it('drains, writes metadata, ends AR and the session, then packages', async () => {
    mockGetSaveFileHandle.mockReturnValue(null);
    const order = (fn: unknown) =>
      (fn as ReturnType<typeof vi.fn>).mock.invocationCallOrder[0]!;
    await handlers.handleStopRecording();

    const frames = order(mockStore.flushPendingFrameWrites);
    const metadata = order(mockStore.writeSessionMetadata);
    const endAr = order(deps.endArSession);
    const endSessionAt = order(mockEndSession);
    const zip = order(mockExportSessionAsZip);
    expect(frames).toBeLessThan(metadata);
    expect(metadata).toBeLessThan(endAr);
    expect(endAr).toBeLessThan(endSessionAt);
    expect(endSessionAt).toBeLessThan(zip);
    // endSession's own write is drained again before the zip.
    const flushes = (
      mockStore.flushPendingActionWrites as ReturnType<typeof vi.fn>
    ).mock.invocationCallOrder;
    expect(flushes.some((at) => at > endSessionAt && at < zip)).toBe(true);
  });

  // Why: the zip button retries a failed packaging (the same job again)
  // and shares the kept zip once it is ready.
  it('retries after a failure and then shares the kept zip', async () => {
    mockGetSaveFileHandle.mockReturnValue(null);
    const zip = new Blob(['zip-bytes']);
    mockExportSessionAsZip
      .mockRejectedValueOnce(new Error('first try'))
      .mockResolvedValueOnce({ blob: zip, fileCount: 4 });
    await handlers.handleStopRecording();
    await vi.waitFor(() => expect(packaging()).toBe('failed'));

    await handlers.handleSharePressed();
    expect(mockExportSessionAsZip).toHaveBeenCalledTimes(2);
    await vi.waitFor(() => expect(packaging()).toBe('ready'));

    await handlers.handleSharePressed();
    expect(mockShareSessionZip).toHaveBeenCalledWith(zip, expect.any(String));
  });

  // Why: the kept zip is tagged with its own session; when the store names
  // another one, sharing it would hand out the wrong recording. The user is
  // told (a toast, visible over the summary) and nothing is shared.
  it('never shares a kept zip of another session', async () => {
    await handlers.handleStopRecording();
    await vi.waitFor(() => expect(packaging()).toBe('ready'));
    const real = mockStore.getState() as unknown as Record<string, unknown>;
    const getState = mockStore.getState as ReturnType<typeof vi.fn>;
    getState.mockReturnValueOnce({
      ...real,
      sessionExport: {
        ...(real.sessionExport as object),
        sessionName: 'recording-other',
      },
    });
    await handlers.handleSharePressed();
    expect(mockShareSessionZip).not.toHaveBeenCalled();
    expect(mockShowToast).toHaveBeenCalledWith(
      expect.stringContaining('no longer available'),
      expect.objectContaining({ severity: 'error' })
    );
    expect(mockPendingExportStore.remove).not.toHaveBeenCalled();
  });

  // Why: leaving a summary whose zip never left the device (it failed, or
  // was built but not shared) must not take the recording off the recovery
  // list: the page state dies with the summary, and the setup screen is then
  // the only way back to it.
  it('keeps a failed and a never-shared recording listed when the summary is left', async () => {
    mockExportSessionAsZip.mockRejectedValueOnce(new Error('broken'));
    await handlers.handleStopRecording();
    await vi.waitFor(() => expect(packaging()).toBe('failed'));
    handlers.cleanupForNewRecording();
    expect(mockPendingExportStore.remove).not.toHaveBeenCalled();

    await handlers.handleStartRecording();
    await handlers.handleStopRecording();
    await vi.waitFor(() => expect(packaging()).toBe('ready'));
    handlers.cleanupForNewRecording();
    expect(mockPendingExportStore.remove).not.toHaveBeenCalled();
  });

  // Why: while the zip is being built, the button does nothing (it is
  // disabled, and a stray tap must not start a second job).
  it('ignores the zip button while packaging', async () => {
    const base = mockStore.getState() as unknown as Record<string, unknown>;
    (mockStore.getState as ReturnType<typeof vi.fn>).mockReturnValue({
      ...base,
      sessionExport: { packaging: 'packaging', sessionName: 'x' },
    });
    await handlers.handleSharePressed();
    expect(mockExportSessionAsZip).not.toHaveBeenCalled();
    expect(mockShareSessionZip).not.toHaveBeenCalled();
  });

  it('should stop image and depth capture', async () => {
    // Why: Sensors must be stopped when recording ends
    await handlers.handleStopRecording();
    expect(mockStopImageCapture).toHaveBeenCalled();
    expect(mockStopDepthCapture).toHaveBeenCalled();
  });

  it('should stop GPS and orientation watches', async () => {
    // Why: All sensor watches must be cleaned up
    await handlers.handleStopRecording();
    expect(mockStopGpsWatch).toHaveBeenCalled();
    expect(mockStopOrientationWatch).toHaveBeenCalled();
    // The AbsoluteOrientationSensor watch must also be torn down (no leak).
    expect(mockStopAbsoluteOrientationWatch).toHaveBeenCalled();
  });

  it('should write session metadata', async () => {
    // Why: session.json must be persisted before ending, and new recordings
    // must keep the current era marker so replay migration stays correct.
    await handlers.handleStopRecording();
    expect(mockStore.writeSessionMetadata).toHaveBeenCalledWith(
      expect.objectContaining({
        version: 1,
        odomCoordVersion: 5,
        contextTag: 'TestScenario',
      })
    );
  });

  // Why: a failed session.json write was only logged, so a zip without its
  // session record (no build, no end time, no frame count) looked like a
  // complete recording until someone opened it. The summary must say so.
  it('names a session.json that could not be written in the summary errors', async () => {
    (
      mockStore.writeSessionMetadata as ReturnType<typeof vi.fn>
    ).mockRejectedValueOnce(new Error('QuotaExceededError'));

    await handlers.handleStopRecording();

    expect(mockShowSessionSummary).toHaveBeenCalledWith(
      expect.objectContaining({
        errors: [SESSION_JSON_NOT_SAVED],
      })
    );
  });

  // Why: the success path keeps the summary free of that line.
  it('adds no session.json error when it was written', async () => {
    await handlers.handleStopRecording();

    expect(mockShowSessionSummary).toHaveBeenCalledWith(
      expect.objectContaining({ errors: [] })
    );
  });

  // Why: the summary is where the measured lengths are read and copied.
  it('hands what was measured to the summary', async () => {
    const measurements = [
      ...pointActions([0, 0, -4]),
      ...pointActions([2, 0, -4]),
    ].reduce(measurementsReducer, undefined);
    const state = mockStore.getState();
    vi.mocked(mockStore.getState).mockImplementation(() => ({
      ...state,
      measurements: measurements!,
    }));
    await handlers.handleStopRecording();
    expect(mockShowSessionSummary).toHaveBeenCalledWith(
      expect.objectContaining({
        measurements: [expect.objectContaining({ value: '2.00 m' })],
      })
    );
  });

  // Why: a broken list of measurements must never cost the recording its
  // Stop. This store has no measurements at all, so listing them throws.
  it('stops as always when the measurements cannot be listed', async () => {
    expect(mockStore.getState().measurements).toBeUndefined();
    await expect(handlers.handleStopRecording()).resolves.toEqual([]);
    expect(mockShowSessionSummary).toHaveBeenCalledWith(
      expect.objectContaining({ measurements: [] })
    );
  });

  // Why: each failed frame write is an image missing from the zip; the
  // summary line must say that, not only count "failures". Pinned per
  // tracker, so swapping the write and capture labels fails.
  it('labels the image write failures as images missing from the zip', async () => {
    await handlers.handleStopRecording();

    expect(deps.collectTrackerErrors).toHaveBeenNthCalledWith(
      1,
      mockWriteFailureTrackerInstance,
      imagesNotSaved,
      expect.any(Array)
    );
    expect(deps.collectTrackerErrors).toHaveBeenNthCalledWith(
      2,
      mockCaptureFailureTrackerInstance,
      imageCaptureFailures,
      expect.any(Array)
    );
  });

  // Why: "1 images" reads as a bug; and a refused frame write drops its
  // empty file, so the image is missing, never empty.
  it('words the image lines in the singular and the plural', () => {
    expect(imagesNotSaved(1)).toBe(
      '1 image could not be saved and is missing from the zip'
    );
    expect(imagesNotSaved(3)).toBe(
      '3 images could not be saved and are missing from the zip'
    );
    expect(actionsNotSaved(1)).toBe(
      '1 recorded action could not be saved and is missing from the zip'
    );
    expect(actionsNotSaved(2)).toBe(
      '2 recorded actions could not be saved and are missing from the zip'
    );
    expect(imageCaptureFailures(1)).toBe('1 image capture failure');
    expect(imageCaptureFailures(2)).toBe('2 image capture failures');
  });

  // Why: an action write that failed is a gap in the recording, and the
  // system-end toast says "saved" whenever the summary lists nothing. The
  // count is read after the final drain, so a write failing in that drain
  // (endSession's own) is counted too.
  it('names lost action writes, counted after the final drain', async () => {
    const real = vi.mocked(mockStore.getState).getMockImplementation()!;
    let lost = 0;
    vi.mocked(mockStore.getState).mockImplementation(() => {
      const state = real() as unknown as {
        recording: Record<string, unknown>;
      };
      return {
        ...state,
        recording: { ...state.recording, failedWriteCount: lost },
      } as unknown as ReturnType<RecorderStore['getState']>;
    });
    vi.mocked(mockStore.flushPendingActionWrites).mockImplementation(() => {
      lost += 1;
      return Promise.resolve();
    });

    const errors = await handlers.handleStopRecording();

    expect(errors).toContain(actionsNotSaved(2));
    expect(mockShowSessionSummary).toHaveBeenCalledWith(
      expect.objectContaining({
        failedWriteCount: 2,
        errors: expect.arrayContaining([actionsNotSaved(2)]) as unknown,
      })
    );
  });

  // Why: a drain that throws was only logged, so the summary (and the
  // system-end toast) said nothing was missing while the end of the
  // recording never reached storage.
  it('names a final save that failed', async () => {
    vi.mocked(mockStore.flushPendingActionWrites).mockRejectedValueOnce(
      new Error('QuotaExceededError')
    );

    const errors = await handlers.handleStopRecording();

    expect(errors).toEqual([FINAL_SAVE_FAILED]);
  });

  // Why: a Stop whose final save failed and whose zip then failed has
  // nothing safe outside the browser. Its list entry, written at Stop with
  // its end time, is what makes the setup screen offer it again; nothing in
  // the stop or packaging path may take it off or release its folder.
  it('keeps a recording listed whose final save and zip both failed', async () => {
    mockGetSaveFileHandle.mockReturnValue(null);
    vi.mocked(mockStore.flushPendingActionWrites).mockRejectedValueOnce(
      new Error('QuotaExceededError')
    );
    mockExportSessionAsZip.mockRejectedValueOnce(new Error('quota exceeded'));

    const errors = await handlers.handleStopRecording();
    const name = handlers.getCurrentSessionName();

    expect(errors).toEqual([FINAL_SAVE_FAILED]);
    await vi.waitFor(() =>
      expect(selectSessionExport(mockStore.getState()).packaging).toBe('failed')
    );
    expect(mockPendingExportStore.add).toHaveBeenLastCalledWith(
      expect.objectContaining({
        sessionName: name,
        recordedAt: expect.any(Number),
      })
    );
    // A released entry is on its way out of the list: the last note must
    // not carry the mark.
    expect(mockPendingExportStore.add.mock.lastCall?.[0]).not.toHaveProperty(
      'released',
      true
    );
    expect(mockPendingExportStore.remove).not.toHaveBeenCalled();
    expect(mockReleaseRecordingFolder).not.toHaveBeenCalled();
  });

  // Why: the trackers are read and cleared before the stop flow's unguarded
  // tail. When that tail throws and the user presses Stop again, the second
  // summary said "No errors" for a recording that had lost images.
  it('keeps the collected image errors for a Stop retried after a throw', async () => {
    (deps.collectTrackerErrors as ReturnType<typeof vi.fn>).mockImplementation(
      (tracker: unknown, describe: (n: number) => string, errors: string[]) => {
        if (tracker) errors.push(describe(2));
      }
    );
    mockComputeFusedPath.mockImplementationOnce(() => {
      throw new Error('summary build failed');
    });
    await expect(handlers.handleStopRecording()).rejects.toThrow(
      'summary build failed'
    );

    await handlers.handleStopRecording();

    expect(mockShowSessionSummary).toHaveBeenCalledWith(
      expect.objectContaining({
        errors: [imagesNotSaved(2), imageCaptureFailures(2)],
      })
    );
  });

  // Why: a system-ended session whose Stop tail throws goes back to setup
  // without the summary's cleanup. Errors kept from that Stop were then
  // shown for the NEXT recording, and its own lost images went unreported.
  it('reports only the new recording image errors after a Stop that threw and a new Start', async () => {
    (deps.collectTrackerErrors as ReturnType<typeof vi.fn>).mockImplementation(
      (
        tracker: { getTotalFailureCount(): number } | null,
        describe: (n: number) => string,
        errors: string[]
      ) => {
        const n = tracker?.getTotalFailureCount() ?? 0;
        if (n > 0) errors.push(describe(n));
      }
    );
    mockWriteFailureTrackerInstance.getTotalFailureCount.mockReturnValue(2);
    mockCaptureFailureTrackerInstance.getTotalFailureCount.mockReturnValue(2);
    mockComputeFusedPath.mockImplementationOnce(() => {
      throw new Error('summary build failed');
    });
    await expect(handlers.handleStopRecording()).rejects.toThrow(
      'summary build failed'
    );
    // Read, never cleared, by the Stop that threw.
    expect(mockWriteFailureTrackerInstance.reset).not.toHaveBeenCalled();

    await handlers.handleStartRecording();
    mockWriteFailureTrackerInstance.getTotalFailureCount.mockReturnValue(5);
    mockCaptureFailureTrackerInstance.getTotalFailureCount.mockReturnValue(1);
    await expect(handlers.handleStopRecording()).resolves.toEqual([
      imagesNotSaved(5),
      imageCaptureFailures(1),
    ]);

    expect(mockShowSessionSummary).toHaveBeenLastCalledWith(
      expect.objectContaining({
        errors: [imagesNotSaved(5), imageCaptureFailures(1)],
      })
    );
    mockWriteFailureTrackerInstance.getTotalFailureCount.mockReturnValue(0);
    mockCaptureFailureTrackerInstance.getTotalFailureCount.mockReturnValue(0);
  });

  // Why: the trackers are cleared once the summary shows them, never before.
  it('clears the trackers only after the summary is shown', async () => {
    const order: string[] = [];
    mockShowSessionSummary.mockImplementationOnce(() => {
      order.push('summary');
    });
    mockWriteFailureTrackerInstance.reset.mockImplementationOnce(() => {
      order.push('reset write');
    });
    mockCaptureFailureTrackerInstance.reset.mockImplementationOnce(() => {
      order.push('reset capture');
    });

    await handlers.handleStopRecording();

    expect(order).toEqual(['summary', 'reset write', 'reset capture']);
  });

  // Why: a Stop superseded by reset() must not clear the guard of the Stop
  // that runs after it, or a third Stop would run a second teardown.
  it('keeps the guard of a newer Stop when an older one settles', async () => {
    let releaseFirst: (() => void) | undefined;
    let releaseSecond: (() => void) | undefined;
    const firstWrite = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    const secondWrite = new Promise<void>((resolve) => {
      releaseSecond = resolve;
    });
    const writeMetadata = mockStore.writeSessionMetadata as ReturnType<
      typeof vi.fn
    >;
    writeMetadata
      .mockReturnValueOnce(firstWrite)
      .mockReturnValueOnce(secondWrite);

    const first = handlers.handleStopRecording();
    await vi.waitFor(() => expect(writeMetadata).toHaveBeenCalledTimes(1));
    handlers.reset();
    const second = handlers.handleStopRecording();
    await vi.waitFor(() => expect(writeMetadata).toHaveBeenCalledTimes(2));

    releaseFirst?.();
    await first;
    expect(handlers.isStopInProgress()).toBe(true);

    releaseSecond?.();
    await second;
    expect(handlers.isStopInProgress()).toBe(false);
  });

  // Why: the system-session-end toast must not say "saved" over a summary
  // that lists missing parts; it reads them from what Stop resolves to.
  it('resolves to the summary errors', async () => {
    (
      mockStore.writeSessionMetadata as ReturnType<typeof vi.fn>
    ).mockRejectedValueOnce(new Error('QuotaExceededError'));

    await expect(handlers.handleStopRecording()).resolves.toEqual([
      SESSION_JSON_NOT_SAVED,
    ]);
  });

  // Why: a second Stop while one runs (the system ending the AR session
  // during a user Stop) must report the running Stop's outcome, not resolve
  // at once with nothing, which the caller took as "saved".
  it('hands a Stop that arrives mid-stop the running Stop outcome', async () => {
    (
      mockStore.writeSessionMetadata as ReturnType<typeof vi.fn>
    ).mockRejectedValueOnce(new Error('QuotaExceededError'));

    const first = handlers.handleStopRecording();
    const second = handlers.handleStopRecording();

    await expect(second).resolves.toEqual([SESSION_JSON_NOT_SAVED]);
    await expect(first).resolves.toEqual([SESSION_JSON_NOT_SAVED]);
    expect(mockStore.writeSessionMetadata).toHaveBeenCalledTimes(1);
  });

  it('should dispatch endSession', async () => {
    // Why: Store must know recording has ended
    await handlers.handleStopRecording();
    expect(mockEndSession).toHaveBeenCalled();
    expect(mockStore.dispatch).toHaveBeenCalled();
  });

  it('should persist the H3 coverage index from the GPS path', async () => {
    // Why: the map-centric recording browser (Step 2 / D1) reads h3Cells from
    // session.json to show roughly where each tour was recorded WITHOUT
    // unzipping GPS data. The stored cells are the deduped res-11 coverage of
    // the walked path; h3Resolution records the capture resolution so older
    // readers stay self-describing if it ever changes.
    (mockStore.getState as ReturnType<typeof vi.fn>).mockReturnValue({
      gpsData: {
        gpsEvents: {
          gpsPositions: [
            { latitude: 50.7495, longitude: 6.4793, timestamp: 1 },
            { latitude: 50.7475, longitude: 6.4812, timestamp: 2 },
            { latitude: 50.7475, longitude: 6.4812, timestamp: 3 }, // dwell → dedup
            { latitude: 50.7451, longitude: 6.4804, timestamp: 4 },
          ],
          odometryPositions: [],
        },
        referencePoints: [],
      },
      recording: {
        sessionMetadata: {
          contextTag: 'TestScenario',
          sessionName: 'test-session',
          startTime: 1000000,
        },
        failedWriteCount: 0,
      },
      scenario: { currentScenarioName: 'TestScenario' },
      refPoints: { entries: [] },
    });

    await handlers.handleStopRecording();

    const expectedCells = gpsPathToCoverageCells([
      { lat: 50.7495, lng: 6.4793 },
      { lat: 50.7475, lng: 6.4812 },
      { lat: 50.7475, lng: 6.4812 },
      { lat: 50.7451, lng: 6.4804 },
    ]);
    expect(expectedCells).toHaveLength(3); // dwell deduped away
    expect(mockStore.writeSessionMetadata).toHaveBeenCalledWith(
      expect.objectContaining({
        h3Cells: expectedCells,
        h3Resolution: H3_RESOLUTION,
      })
    );
  });

  it('should call collectTrackerErrors for both trackers', async () => {
    // Why: Failure counts must be collected before showing summary
    await handlers.handleStopRecording();
    expect(deps.collectTrackerErrors).toHaveBeenCalledTimes(2);
  });

  it('should replace screen state with summary', async () => {
    // Why: Recording → Summary is a terminal state transition
    await handlers.handleStopRecording();
    expect(mockReplaceScreenState).toHaveBeenCalledWith('summary');
  });

  it('should show session summary with data', async () => {
    // Why: User sees recording results after stopping
    await handlers.handleStopRecording();
    expect(mockShowSessionSummary).toHaveBeenCalledWith(
      expect.objectContaining({
        gpsEventCount: expect.any(Number),
        imageCount: expect.any(Number),
      })
    );
  });

  it('should stop and null out sync manager', async () => {
    // Why: Sync manager must be cleaned up
    // Restart with sync manager active
    mockGetSaveFileHandle.mockReturnValue({});
    await handlers.handleStartRecording();
    vi.clearAllMocks();

    await handlers.handleStopRecording();
    // Stopped, and a sync already running awaited.
    expect(mockSyncManagerInstance.stopAndSettle).toHaveBeenCalledTimes(1);
  });

  it('should generate ZIP from OPFS when no external save location', async () => {
    // Why: summary always needs ZIP data for the share button
    mockGetSaveFileHandle.mockReturnValue(null);
    await handlers.handleStopRecording();
    expect(mockExportSessionAsZip).toHaveBeenCalled();
  });

  // -- WriteQueue drain before actions/ readers: the persistence middleware's
  // WriteQueue is async, so an action dispatched moments before Stop can still
  // be queued when the stop flow reads `actions/`. performStop must await the
  // store's drain hook BEFORE the final sync and BEFORE the OPFS zip export,
  // or a trailing mark silently misses the zip. ------------------------------

  it('flushes pending action writes BEFORE the OPFS zip export', async () => {
    mockGetSaveFileHandle.mockReturnValue(null);

    await handlers.handleStopRecording();

    const flushMock = mockStore.flushPendingActionWrites as ReturnType<
      typeof vi.fn
    >;
    expect(flushMock).toHaveBeenCalled();
    expect(mockExportSessionAsZip).toHaveBeenCalled();
    expect(flushMock.mock.invocationCallOrder[0]!).toBeLessThan(
      mockExportSessionAsZip.mock.invocationCallOrder[0]!
    );
  });

  it('flushes pending action writes BEFORE the final external zip write', async () => {
    mockGetSaveFileHandle.mockReturnValue({});
    await handlers.handleStartRecording();
    vi.clearAllMocks();

    await handlers.handleStopRecording();

    const flushMock = mockStore.flushPendingActionWrites as ReturnType<
      typeof vi.fn
    >;
    expect(flushMock).toHaveBeenCalled();
    expect(mockSyncToExternalZip).toHaveBeenCalled();
    expect(flushMock.mock.invocationCallOrder[0]!).toBeLessThan(
      mockSyncToExternalZip.mock.invocationCallOrder[0]!
    );
    // The periodic sync was settled before that write, so the two never race.
    expect(
      mockSyncManagerInstance.stopAndSettle.mock.invocationCallOrder[0]!
    ).toBeLessThan(mockSyncToExternalZip.mock.invocationCallOrder[0]!);
  });

  // ── Re-entrancy & concurrent teardown (Sentry issue 7319627943) ──────────
  //
  // The final sync awaited in handleStopRecording can take 20+ seconds for a
  // large session. The Stop button stayed live, so users tapped it again. The
  // second invocation ran the whole teardown concurrently and stopped + nulled
  // the shared `syncManager` while the first call was still suspended at
  // `await syncManager.syncNow()`. When the first resumed it executed
  // `syncManager.stop()` on the now-null reference →
  // "TypeError: Cannot read properties of null (reading 'stop')".

  it('does not throw and stops the sync manager once when Stop is tapped twice mid-sync', async () => {
    mockGetSaveFileHandle.mockReturnValue({});
    await handlers.handleStartRecording();
    vi.clearAllMocks();

    // First final sync stays pending (models the slow ZIP export); a second sync
    // would resolve immediately (SyncManager's "already in progress, skipping").
    let releaseFirstSync!: () => void;
    const firstSync = new Promise<void>((resolve) => {
      releaseFirstSync = resolve;
    });
    mockSyncManagerInstance.stopAndSettle
      .mockReturnValueOnce(firstSync)
      .mockResolvedValue(undefined);

    // First Stop tap: suspends at `await syncManager.stopAndSettle()`.
    const firstStop = handlers.handleStopRecording();
    await vi.waitFor(() =>
      expect(mockSyncManagerInstance.stopAndSettle).toHaveBeenCalled()
    );

    // Second Stop tap while the first is still in flight: the re-entrancy guard
    // must make it join the first rather than run a concurrent teardown.
    const secondStop = handlers.handleStopRecording();

    // Release the first sync; the first call resumes past its await.
    releaseFirstSync();

    // The crash manifested as an unhandled rejection of this first stop.
    await expect(firstStop).resolves.toEqual([]);
    await expect(secondStop).resolves.toEqual([]);

    // The single live sync manager is stopped exactly once, and the terminal
    // summary transition happens once — the second tap did nothing.
    expect(mockSyncManagerInstance.stopAndSettle).toHaveBeenCalledTimes(1);
    expect(mockShowSessionSummary).toHaveBeenCalledTimes(1);
  });

  // Why: the guard was installed only after runStop's synchronous start
  // (the busy button and the first stop-step dispatch). A store listener
  // re-entering Stop from that dispatch ran a second teardown beside the
  // first instead of joining it.
  it('joins a Stop re-entered from the first stop-step dispatch', async () => {
    let second: Promise<readonly string[]> | null = null;
    let reentered = false;
    const dispatch = vi.mocked(mockStore.dispatch);
    const real = dispatch.getMockImplementation()!;
    dispatch.mockImplementation(
      (action: { type: string; payload?: unknown }) => {
        if (!reentered && action.payload === 'stopping') {
          reentered = true;
          second = handlers.handleStopRecording();
        }
        return real(action);
      }
    );

    const first = handlers.handleStopRecording();

    await expect(first).resolves.toEqual([]);
    expect(second).not.toBeNull();
    await expect(second).resolves.toEqual([]);
    expect(mockShowSessionSummary).toHaveBeenCalledTimes(1);
  });

  it('marks the Stop button busy when stopping begins, even if the final sync fails', async () => {
    // UI feedback for async actions (CLAUDE.md): the multi-second final sync
    // must move the Stop button to a distinguishable in-progress state — both as
    // feedback and to remove the double-tap that triggered the crash. This must
    // hold even when the sync rejects.
    mockGetSaveFileHandle.mockReturnValue({});
    await handlers.handleStartRecording();
    vi.clearAllMocks();
    mockSyncManagerInstance.stopAndSettle.mockRejectedValueOnce(
      new Error('network down')
    );

    await handlers.handleStopRecording();

    expect(mockSetStopButtonBusy).toHaveBeenCalledWith(true);
  });

  it('reports a stop in progress for its whole duration, and not before or after', async () => {
    // WHY: Stop flushes the action writes BEFORE the zip export and ends the
    // session only after it, so a note dispatched in between passes the
    // isRecording gate yet can miss the zip. The sun check's note recorder
    // reads this getter to refuse that window (sun-sighting-note.ts).
    mockGetSaveFileHandle.mockReturnValue(null);
    await handlers.handleStartRecording();
    vi.clearAllMocks();
    const seenDuringStop: boolean[] = [];
    mockComputeFusedPath.mockImplementationOnce(() => {
      seenDuringStop.push(handlers.isStopInProgress());
      return undefined;
    });
    expect(handlers.isStopInProgress()).toBe(false);

    await handlers.handleStopRecording().catch(() => {});

    expect(seenDuringStop).toEqual([true]);
    expect(handlers.isStopInProgress()).toBe(false);
  });

  it('restores the Stop button to idle when performStop throws, so the UI is not bricked', async () => {
    // UI feedback for async actions (CLAUDE.md): if teardown throws *after* the
    // button is marked busy but *before* hideRecordingControls() runs (e.g. the
    // summary screen fails to render, or an end-session subscriber throws), the
    // recording controls stay on screen with the Stop button stuck disabled +
    // "Stopping…" forever — a bricked UI. The busy state set on entry must be
    // symmetrically restored on the error path, and the error must still
    // propagate so it is reported (Sentry) rather than swallowed.
    mockGetSaveFileHandle.mockReturnValue(null);
    await handlers.handleStartRecording();
    vi.clearAllMocks();

    // Inject the throw in the unguarded tail *before* hideRecordingControls()
    // runs (computeFusedPath builds the summary at performStop line ~709, the
    // controls are hidden at ~734), so the recording controls genuinely stay on
    // screen and the stuck button is the only thing keeping the UI usable.
    const tailError = new Error('summary build failed');
    mockComputeFusedPath.mockImplementationOnce(() => {
      throw tailError;
    });

    await expect(handlers.handleStopRecording()).rejects.toThrow(tailError);

    // Busy on entry, then restored to idle on the failure path.
    expect(mockSetStopButtonBusy).toHaveBeenCalledWith(true);
    expect(mockSetStopButtonBusy).toHaveBeenCalledWith(false);
    // We threw before the terminal transition, so the recording controls are
    // still visible (and the summary never rendered) — the idle restoration of
    // the Stop button is what un-bricks the UI.
    expect(mockHideRecordingControls).not.toHaveBeenCalled();
    expect(mockShowSessionSummary).not.toHaveBeenCalled();
  });

  it('is unaffected by cleanupForNewRecording racing the in-flight final sync', async () => {
    // Defense in depth (capture-local): the other concurrent path is an XR
    // session-end firing cleanupForNewRecording() while the final sync is still
    // awaiting. Because performStop captures the manager and nulls the shared
    // field before the await, cleanup sees null and must not double-stop it.
    mockGetSaveFileHandle.mockReturnValue({});
    await handlers.handleStartRecording();
    vi.clearAllMocks();

    let releaseSync!: () => void;
    const sync = new Promise<void>((resolve) => {
      releaseSync = resolve;
    });
    mockSyncManagerInstance.stopAndSettle.mockReturnValueOnce(sync);

    const stop = handlers.handleStopRecording();
    // The stop has claimed the manager and is waiting on it.
    await vi.waitFor(() =>
      expect(mockSyncManagerInstance.stopAndSettle).toHaveBeenCalled()
    );

    // XR session-end teardown fires mid-sync.
    handlers.cleanupForNewRecording();

    releaseSync();
    await expect(stop).resolves.toEqual([]);
    // Settled once by the stop; cleanup saw the claimed (null) field.
    expect(mockSyncManagerInstance.stopAndSettle).toHaveBeenCalledTimes(1);
    expect(mockSyncManagerInstance.stop).not.toHaveBeenCalled();
  });

  it('should call exportSessionAsZip on main thread (known limitation)', async () => {
    // Why: ZIP export currently runs on the main thread, blocking
    // the UI during stop-recording. This test verifies the current behavior so
    // any future Worker-offload refactor has a baseline to replace.
    // When offloaded, this test should be updated to verify Worker usage.
    mockGetSaveFileHandle.mockReturnValue(null);
    await handlers.handleStopRecording();

    // exportSessionAsZip is called directly (not via a Worker)
    expect(mockExportSessionAsZip).toHaveBeenCalledWith(
      expect.any(String), // scenarioName
      expect.any(String), // sessionName
      expect.any(Object) // options { contributors }
    );
  });

  it('should clean up store subscription', async () => {
    // Why: Prevents memory leaks from dangling subscriptions
    await handlers.handleStopRecording();
    expect(mockUnsubscribe).toHaveBeenCalled();
  });

  it('should hide frame count HUD element', async () => {
    // Why: Frame counter is only visible during recording
    await handlers.handleStopRecording();
    expect(mockHideFrameCount).toHaveBeenCalled();
  });

  it('should hide recording controls before showing summary', async () => {
    // Why: Recording controls (Stop, Ref Point, pulsing indicator) must be
    // hidden when transitioning to the summary screen. Leaving them visible
    // causes CSS animation waste, accessibility issues, and potential touch
    // bleed-through under the 90% opacity summary overlay.
    await handlers.handleStopRecording();
    expect(mockHideRecordingControls).toHaveBeenCalled();
  });

  it('should capture endTime at stop and use consistently in metadata and summary', async () => {
    // Why: Both session metadata (endedAt) and the summary panel (endTime)
    // must use the same timestamp — the moment recording stopped, not a
    // later time after async operations (sync, ZIP export) have completed.
    // If Date.now() is called independently for each, the endTime drifts.
    const stopTime = 1700000000000;
    let callCount = 0;
    vi.spyOn(Date, 'now').mockImplementation(() => {
      callCount++;
      // Each call returns a progressively later time to expose independent calls
      return stopTime + (callCount - 1) * 10000;
    });

    await handlers.handleStopRecording();

    // Summary endTime must be the captured stop time (first Date.now call)
    const summaryCall = mockShowSessionSummary.mock.calls[0]?.[0] as {
      duration: { startTime: number; endTime: number };
    };
    expect(summaryCall.duration.endTime).toBe(stopTime);

    // Metadata endedAt must match the same captured stop time
    const metadataCall = (
      mockStore.writeSessionMetadata as ReturnType<typeof vi.fn>
    ).mock.calls[0]?.[0] as { endedAt: string };
    expect(new Date(metadataCall.endedAt).getTime()).toBe(stopTime);

    vi.restoreAllMocks();
  });

  it('should include build info in session metadata', async () => {
    // Why: session.json must carry build metadata (commit hash, versions,
    // build time) so that exported ZIPs are self-describing for debugging.
    await handlers.handleStopRecording();

    const metadataCall = (
      mockStore.writeSessionMetadata as ReturnType<typeof vi.fn>
    ).mock.calls[0]?.[0] as { build?: unknown };
    expect(metadataCall.build).toEqual({
      commitHash: 'abc1234',
      appVersion: '0.1.0',
      libraryVersion: '1.0.0',
      frameworkVersion: '0.1.0',
      buildTime: '2026-04-20T10:00:00.000Z',
    });
  });

  it('should store pageUrl without query or hash in session metadata', async () => {
    // Why: session.json is exported and shared, so debug URL metadata must not
    // persist query-string tokens or hash fragments that may contain secrets.
    vi.stubGlobal('location', {
      href: 'https://example.com/recorder/session?scenario=test&token=secret#debug-panel',
    });

    await handlers.handleStopRecording();

    const metadataCall = (
      mockStore.writeSessionMetadata as ReturnType<typeof vi.fn>
    ).mock.calls[0]?.[0] as { pageUrl?: string };
    expect(metadataCall.pageUrl).toBe('https://example.com/recorder/session');
  });

  it('should preserve scheme for file:// URLs in session metadata', async () => {
    // Why: file:// URLs have an opaque origin (url.origin === "null"), so
    // naively concatenating origin + pathname would produce a broken value
    // like "null/C:/foo/index.html". The sanitizer must preserve the scheme.
    vi.stubGlobal('location', {
      href: 'file:///C:/foo/index.html?token=secret#frag',
    });

    await handlers.handleStopRecording();

    const metadataCall = (
      mockStore.writeSessionMetadata as ReturnType<typeof vi.fn>
    ).mock.calls[0]?.[0] as { pageUrl?: string };
    expect(metadataCall.pageUrl).toBe('file:///C:/foo/index.html');
  });

  it('should omit pageUrl when location href is unavailable', async () => {
    // Why: stop-recording must degrade gracefully in tests or non-browser
    // environments where location metadata is missing.
    vi.stubGlobal('location', {});

    await handlers.handleStopRecording();

    const metadataCall = (
      mockStore.writeSessionMetadata as ReturnType<typeof vi.fn>
    ).mock.calls[0]?.[0] as { pageUrl?: string };
    expect(metadataCall.pageUrl).toBeUndefined();
  });

  it('should still write session metadata when build info lookup fails', async () => {
    // Why: Build metadata is optional debug information. A lookup failure must
    // not skip session.json or break stop-recording cleanup.
    mockGetBuildInfo.mockImplementationOnce(() => {
      throw new Error('Missing or invalid build metadata: __BUILD_COMMIT__');
    });

    await handlers.handleStopRecording();

    expect(mockStore.writeSessionMetadata).toHaveBeenCalledWith(
      expect.objectContaining({
        version: 1,
        contextTag: 'TestScenario',
      })
    );

    const metadataCall = (
      mockStore.writeSessionMetadata as ReturnType<typeof vi.fn>
    ).mock.calls[0]?.[0] as { build?: unknown };
    expect(metadataCall.build).toBeUndefined();
  });

  it('should include alignment snapshot GPS path in summary data', async () => {
    // Why: alignment snapshots must be converted to GPS coords and included in
    // the summary so the summary map can render red dots at alignment positions.
    //
    // The visualizer returns NUE positions; the handler converts them to GPS coords
    // using calcGpsCoords and the zeroRef, then adds them to SessionSummaryData.
    mockGpsEventVisualizer.getAlignmentSnapshotPositions.mockReturnValue([
      [10, 0, 5],
      [20, 1, 10],
    ]);

    // Provide GPS data so there's a zeroRef available
    (mockStore.getState as ReturnType<typeof vi.fn>).mockReturnValue({
      gpsData: {
        gpsEvents: {
          gpsPositions: [
            {
              latitude: 50.0,
              longitude: 8.0,
              zeroRef: { lat: 50.0, lon: 8.0 },
              coordinates: [0, 0, 0],
              weight: 1,
              timestamp: Date.now(),
            },
          ],
          odometryPositions: [[0, 0, 0]],
          alignmentMatrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
        },
        referencePoints: [],
      },
      recording: {
        sessionMetadata: {
          contextTag: 'Test',
          sessionName: 'test-session',
          startTime: Date.now() - 60000,
        },
        failedWriteCount: 0,
      },
      scenario: {
        currentScenarioName: 'Test',
      },
      refPoints: { entries: [] },
    });

    await handlers.handleStopRecording();

    expect(
      mockGpsEventVisualizer.getAlignmentSnapshotPositions
    ).toHaveBeenCalled();

    const summaryCall = mockShowSessionSummary.mock.calls[0]?.[0] as {
      alignmentSnapshotPath?: Array<{ lat: number; lng: number }>;
    };
    expect(summaryCall).toBeDefined();
    expect(summaryCall.alignmentSnapshotPath).toBeDefined();
    expect(summaryCall.alignmentSnapshotPath).toHaveLength(2);
    // Each entry should be a GpsCoord with lat/lng
    for (const coord of summaryCall.alignmentSnapshotPath!) {
      expect(typeof coord.lat).toBe('number');
      expect(typeof coord.lng).toBe('number');
    }
  });
});

describe('handleBackDuringRecording', () => {
  let handlers: RecordingSessionHandlers;
  let deps: RecordingSessionDeps;

  beforeEach(() => {
    vi.clearAllMocks();
    deps = createMockDeps();
    handlers = createRecordingSessionHandlers(deps);
  });

  it('should show confirm dialog', async () => {
    // Why: User must confirm they want to stop recording
    await handlers.handleBackDuringRecording();
    expect(mockShowConfirmDialog).toHaveBeenCalledWith(
      expect.objectContaining({
        message: 'Stop recording and go back?',
      })
    );
  });

  it('should re-push recording state when user cancels', async () => {
    // Why: Navigation state must be restored after cancelled back
    mockShowConfirmDialog.mockResolvedValueOnce(false);
    await handlers.handleBackDuringRecording();
    expect(mockPushScreenState).toHaveBeenCalledWith('recording');
  });

  it('should stop recording when user confirms', async () => {
    // Why: Confirmed back = stop recording flow
    // Need a started recording for stop to work
    await handlers.handleStartRecording();
    vi.clearAllMocks();
    mockShowConfirmDialog.mockResolvedValueOnce(true);
    await handlers.handleBackDuringRecording();
    expect(mockShowSessionSummary).toHaveBeenCalled();
  });

  it('should block concurrent calls via synchronous lock', async () => {
    // Why: Rapid back presses must not spawn multiple dialogs
    // Make dialog hang until we resolve it
    let resolveDialog!: (v: boolean) => void;
    mockShowConfirmDialog.mockReturnValueOnce(
      new Promise((r) => {
        resolveDialog = r;
      })
    );

    const first = handlers.handleBackDuringRecording();
    // Second call while first is pending
    await handlers.handleBackDuringRecording();
    // Second call should re-push state without showing dialog
    expect(mockPushScreenState).toHaveBeenCalledWith('recording');
    expect(mockShowConfirmDialog).toHaveBeenCalledTimes(1);

    // Resolve first dialog
    resolveDialog(false);
    await first;
  });

  it('should re-push recording state on error', async () => {
    // Why: Navigation must not break if dialog throws
    mockShowConfirmDialog.mockRejectedValueOnce(new Error('dialog error'));
    await handlers.handleBackDuringRecording();
    expect(mockPushScreenState).toHaveBeenCalledWith('recording');
  });

  it('should reset lock after completion', async () => {
    // Why: Lock must be released so subsequent back presses work
    mockShowConfirmDialog.mockResolvedValueOnce(false);
    await handlers.handleBackDuringRecording();

    vi.clearAllMocks();
    // Second call should work normally (lock was released)
    mockShowConfirmDialog.mockResolvedValueOnce(false);
    await handlers.handleBackDuringRecording();
    expect(mockShowConfirmDialog).toHaveBeenCalledTimes(1);
  });
});

describe('cleanupForNewRecording', () => {
  let handlers: RecordingSessionHandlers;
  let deps: RecordingSessionDeps;

  beforeEach(async () => {
    vi.clearAllMocks();
    deps = createMockDeps();
    handlers = createRecordingSessionHandlers(deps);
    // Start a recording to create state that needs cleanup
    await handlers.handleStartRecording();
    vi.clearAllMocks();
  });

  it('should unsubscribe from store', () => {
    // Why: the old subscription must be removed before the next recording
    handlers.cleanupForNewRecording();
    expect(mockUnsubscribe).toHaveBeenCalled();
  });

  it('should reset failure trackers', () => {
    // Why: Trackers must be cleaned up and nulled for next session
    handlers.cleanupForNewRecording();
    expect(mockWriteFailureTrackerInstance.reset).toHaveBeenCalled();
    expect(mockCaptureFailureTrackerInstance.reset).toHaveBeenCalled();
  });

  it('should stop sync manager if active', async () => {
    // Why: Sync must be stopped between recordings
    // Start with sync manager
    mockGetSaveFileHandle.mockReturnValue({});
    await handlers.handleStartRecording();
    vi.clearAllMocks();

    handlers.cleanupForNewRecording();
    expect(mockSyncManagerInstance.stop).toHaveBeenCalled();
  });

  it('should clear session name', () => {
    // Why: Session name resets between recordings
    handlers.setCurrentSessionName('test-session');
    handlers.cleanupForNewRecording();
    expect(handlers.getCurrentSessionName()).toBe('');
  });
});

describe('reset', () => {
  let handlers: RecordingSessionHandlers;

  beforeEach(() => {
    vi.clearAllMocks();
    handlers = createRecordingSessionHandlers(createMockDeps());
  });

  it('should clear session name', () => {
    // Why: Full reset clears all state
    handlers.setCurrentSessionName('my-session');
    handlers.reset();
    expect(handlers.getCurrentSessionName()).toBe('');
  });
});

describe('tracker proxy methods', () => {
  let handlers: RecordingSessionHandlers;
  let deps: RecordingSessionDeps;

  beforeEach(() => {
    vi.clearAllMocks();
    deps = createMockDeps();
    handlers = createRecordingSessionHandlers(deps);
  });

  it('should be no-ops before recording starts (no trackers)', () => {
    // Why: Proxies must be null-safe before trackers are created
    expect(() => handlers.recordWriteSuccess()).not.toThrow();
    expect(() => handlers.recordWriteFailure(new Error('test'))).not.toThrow();
    expect(() => handlers.recordCaptureSuccess()).not.toThrow();
    expect(() => handlers.recordCaptureFailure()).not.toThrow();
  });

  it('should delegate to trackers after recording starts', async () => {
    // Why: During recording, proxy methods reach the real trackers
    await handlers.handleStartRecording();

    handlers.recordWriteSuccess();
    expect(mockWriteFailureTrackerInstance.recordSuccess).toHaveBeenCalled();

    handlers.recordWriteFailure(new Error('disk full'));
    expect(mockWriteFailureTrackerInstance.recordFailure).toHaveBeenCalledWith(
      expect.any(Error)
    );

    handlers.recordCaptureSuccess();
    expect(mockCaptureFailureTrackerInstance.recordSuccess).toHaveBeenCalled();

    handlers.recordCaptureFailure();
    expect(mockCaptureFailureTrackerInstance.recordFailure).toHaveBeenCalled();
  });
});

describe('AbsCompass HUD timer - factory-pattern isolation', () => {
  // The sidecar documents the factory invariant: "Each call to
  // createRecordingSessionHandlers returns independent state. No module-level
  // mutable state." The live AbsCompass HUD refresh timer must therefore be
  // per-instance. When the timer handle lives in a module-level variable shared
  // across instances, a SECOND handlers instance starting recording runs
  // startAbsCompassHudUpdates() → stopAbsCompassHudUpdates(), which — reading the
  // shared module variable — clears the FIRST instance's still-live HUD interval.
  // Two concurrent sessions then collapse onto a single timer (cross-session
  // interference / timer leak). This test pins the isolation.
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('a second instance starting recording must not clear the first instance HUD timer', async () => {
    const setIntervalSpy = vi.spyOn(globalThis, 'setInterval');
    const clearIntervalSpy = vi.spyOn(globalThis, 'clearInterval');

    const handlersA = createRecordingSessionHandlers(createMockDeps());
    await handlersA.handleStartRecording();

    // createSyncManager and every sensor watch are mocked, so the only timer the
    // start flow arms is the AbsCompass HUD refresh interval. Capture its id.
    expect(setIntervalSpy).toHaveBeenCalledTimes(1);
    const aHudIntervalId = setIntervalSpy.mock.results[0]?.value;

    clearIntervalSpy.mockClear();

    const handlersB = createRecordingSessionHandlers(createMockDeps());
    await handlersB.handleStartRecording();

    // With shared module state, B's start cleared A's interval. With per-instance
    // state, B's own (null) timer means nothing of A's is touched.
    const clearedAsTimer = clearIntervalSpy.mock.calls.some(
      ([id]) => id === aHudIntervalId
    );
    expect(clearedAsTimer).toBe(false);
  });
});

// -- Prior ref-point load decoupled from GPS ----------------------------------

describe('loadPriorReferencePoints (via handleStartRecording) - GPS decoupling', () => {
  let handlers: RecordingSessionHandlers;
  let deps: RecordingSessionDeps;
  const scenarioHandle = {} as FileSystemDirectoryHandle;

  beforeEach(() => {
    vi.clearAllMocks();
    // The file-wide default is a null handle (skips the load entirely);
    // these tests need a scenario so the load path actually runs.
    mockGetCurrentScenarioHandle.mockReturnValue(scenarioHandle);
    deps = createMockDeps({
      loadAndDisplayRefPoints: vi
        .fn()
        .mockResolvedValue({ refPointCount: 2, observationCount: 5 }),
    });
    handlers = createRecordingSessionHandlers(deps);
  });

  afterEach(() => {
    // clearAllMocks does NOT reset mockReturnValue — restore the file-wide
    // default explicitly so the handle override cannot leak into other tests.
    mockGetCurrentScenarioHandle.mockReturnValue(null);
  });

  it('dispatches imported entries into the store even when the zeroRef wait times out', async () => {
    // Why this test matters: round-4 A3 — the 2D map needs only lat/lon from
    // the store, so a GPS-starved start must not lose the locally-stored ref
    // points. The default waitForZeroReference mock resolves null (timeout).
    await handlers.handleStartRecording();

    await vi.waitFor(() =>
      expect(deps.loadAndDisplayRefPoints).toHaveBeenCalledWith(scenarioHandle)
    );
    // The error channel still fires — 3D/AR placement genuinely needs GPS…
    await vi.waitFor(() =>
      expect(mockShowError).toHaveBeenCalledWith(
        'No GPS signal received. Move outdoors for better reception.'
      )
    );
    // …but the status reflects BOTH facts: GPS missing AND the load succeeded
    // (round-4 interview decision 6).
    expect(mockUpdateStatus).toHaveBeenCalledWith(
      expect.stringContaining(
        'GPS unavailable | 2 ref points (5 observations) loaded'
      )
    );
  });

  it('shows nothing about GPS when the user is not asked to care for it', async () => {
    // Why this test matters: a scan for a splat is often made indoors, where
    // "move outdoors" is wrong advice. The GPS watch itself must still run,
    // so that a fix that does come is recorded.
    deps = createMockDeps({
      quietGps: true,
      loadAndDisplayRefPoints: vi
        .fn()
        .mockResolvedValue({ refPointCount: 0, observationCount: 0 }),
    });
    handlers = createRecordingSessionHandlers(deps);
    await handlers.handleStartRecording();
    await vi.waitFor(() =>
      expect(deps.waitForZeroReference).toHaveBeenCalled()
    );
    await Promise.resolve();

    const show = mockCreateGpsErrorHandler.mock.calls.at(-1)![0] as (
      message: string
    ) => void;
    show('GPS position unavailable. Move outdoors for better signal.');
    expect(mockShowError).not.toHaveBeenCalled();
    expect(mockUpdateStatus.mock.calls.flat().join()).not.toContain('GPS');
    expect(mockStartGpsWatch).toHaveBeenCalled();
  });

  it('does not ask for the location during a scan that does without it', async () => {
    // Why this test matters: the watch makes the browser ask when nobody has
    // answered yet, and its question would lie over the camera picture.
    mockGeolocationState.mockResolvedValueOnce('prompt');
    handlers = createRecordingSessionHandlers(
      createMockDeps({ quietGps: true })
    );
    await handlers.handleStartRecording();
    await vi.waitFor(() => expect(mockGeolocationState).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(mockStartGpsWatch).not.toHaveBeenCalled();
  });

  it('loads + dispatches BEFORE waiting for the zeroRef (map view must not wait for GPS)', async () => {
    // Why this test matters: with the load ordered after the wait, the live
    // map loses its data source for up to 30 s even though OPFS is local.
    await handlers.handleStartRecording();

    await vi.waitFor(() =>
      expect(deps.loadAndDisplayRefPoints).toHaveBeenCalled()
    );
    const loadOrder = vi.mocked(deps.loadAndDisplayRefPoints).mock
      .invocationCallOrder[0]!;
    const waitOrder = vi.mocked(deps.waitForZeroReference).mock
      .invocationCallOrder[0]!;
    expect(loadOrder).toBeLessThan(waitOrder);
  });

  it('sets the zeroRef on the 3D visualizer and reports the loaded counts when GPS arrives', async () => {
    // Why this test matters: pins the success path across the A3 reorder —
    // the sphere placement still receives the zeroRef, and the status shows
    // the same counts as before.
    deps = createMockDeps({
      loadAndDisplayRefPoints: vi
        .fn()
        .mockResolvedValue({ refPointCount: 2, observationCount: 5 }),
      waitForZeroReference: vi.fn().mockResolvedValue({ lat: 50, lon: 8 }),
    });
    handlers = createRecordingSessionHandlers(deps);

    await handlers.handleStartRecording();

    await vi.waitFor(() =>
      expect(mockRefPointVisualizer.setZeroRef).toHaveBeenCalledWith({
        lat: 50,
        lon: 8,
      })
    );
    expect(mockUpdateStatus).toHaveBeenCalledWith(
      expect.stringContaining('2 ref points (5 observations) loaded')
    );
    expect(mockShowError).not.toHaveBeenCalled();
  });
});
