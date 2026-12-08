// @vitest-environment jsdom
/**
 * Integration tests for the live-QR wiring in live AR mode (main.ts) — recorder
 * live-QR WS-2/WS-5.
 *
 * Why these tests matter: QR capture is OPT-IN (recording-options `qr.enabled`).
 * When enabled, handleEnterAR MUST register the camera-frame callback BEFORE
 * initAR and wire the producer + debug viz (`wireQrRecording`) after AR init; and
 * resetMainState / re-entry MUST dispose that wiring (subscription/GPU-leak
 * regression). The `qr.enabled === false` (NOT wired) side is covered by the other
 * main.*-wiring tests, whose options have qr disabled and which never call
 * `wireQrRecording`. Mock harness follows the occupancy-cubes precedent.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import './test-utils/main-module-stubs';
import type * as SessionLogCollectorModule from './recording/session-log-collector';

// ---------- hoisted mocks ----------

const { mockWireQrRecording, qrRecordingDisposers } = vi.hoisted(() => {
  const qrRecordingDisposers: Array<() => void> = [];
  return {
    qrRecordingDisposers,
    mockWireQrRecording: vi.fn((_options: unknown) => {
      const dispose = vi.fn();
      qrRecordingDisposers.push(dispose);
      return dispose;
    }),
  };
});

// The session log the mocked session handlers report (null outside a
// recording).
const { mockGetSessionLogText } = vi.hoisted(() => ({
  mockGetSessionLogText: vi.fn(
    (maxChars?: number): string | null => `session log, at most ${maxChars}`
  ),
}));

// The perf window the mocked session handlers report as current.
const { perfWindow } = vi.hoisted(() => ({
  perfWindow: { qrCapture: vi.fn() },
}));

const { mockGetArWorldGroup, mockGetScene, mockGetCamera } = vi.hoisted(() => {
  const mockArWorldGroup = { name: 'ar-world' };
  const mockScene = { name: 'scene' };
  const mockCamera = { name: 'camera' };
  return {
    mockGetArWorldGroup: vi.fn().mockReturnValue(mockArWorldGroup),
    mockGetScene: vi.fn().mockReturnValue(mockScene),
    mockGetCamera: vi.fn().mockReturnValue(mockCamera),
  };
});

// ---------- module under test seam ----------

vi.mock('./qr/wire-qr-recording', () => ({
  wireQrRecording: mockWireQrRecording,
}));

// The revisit correction's wiring, with its tile hook: QR debug objects and
// the cyan GPS markers must be routed to it when it is on.
const { mockRevisitPlaced } = vi.hoisted(() => ({
  mockRevisitPlaced: vi.fn(),
}));
vi.mock('./ar/wire-revisit-correction', () => ({
  wireRevisitCorrection: vi.fn(() => ({
    onPlaced: mockRevisitPlaced,
    onCapture: vi.fn(),
    onDepth: vi.fn(),
    logText: vi.fn(() => ''),
    startRecording: vi.fn(() => null),
    dispose: vi.fn(),
  })),
}));

// ---------- framework + app mocks (occupancy-cubes precedent) ----------

vi.mock('gps-plus-slam-app-framework/visualization/camera-follower', () => ({
  createCameraFollower: vi.fn().mockReturnValue({
    object3D: { name: 'camera-follower' },
    update: vi.fn(),
    dispose: vi.fn(),
  }),
}));
vi.mock('gps-plus-slam-app-framework/visualization/gps-compass-cubes', () => ({
  createGpsCompassCubes: vi.fn(),
}));
vi.mock('gps-plus-slam-app-framework/ar/webxr-session', () => ({
  initAR: vi.fn().mockResolvedValue(undefined),
  isWebXRSupported: vi.fn().mockResolvedValue(true),
  getCurrentArPose: vi.fn().mockReturnValue(null),
  applyAlignmentMatrix: vi.fn(),
  startImageCapture: vi.fn(),
  stopImageCapture: vi.fn(),
  startDepthCapture: vi.fn(),
  stopDepthCapture: vi.fn(),
  startCameraFrameCapture: vi.fn(),
  stopCameraFrameCapture: vi.fn(),
  getScene: mockGetScene,
  getCamera: mockGetCamera,
  getArWorldGroup: mockGetArWorldGroup,
  getImageCaptureFrameCount: vi.fn().mockReturnValue(0),
  getDepthSampleCount: vi.fn().mockReturnValue(0),
}));
vi.mock('gps-plus-slam-js', () => ({
  odometryTrackingRestarted: vi.fn((payload: unknown) => ({
    type: 'gpsData/odometryTrackingRestarted',
    payload,
  })),
}));

vi.mock('./ui/hud', () => ({
  initUI: vi.fn(),
  showError: vi.fn(),
  updateStatus: vi.fn(),
  updateArInfo: vi.fn(),
  updateGpsInfo: vi.fn(),
  updateFrameCount: vi.fn(),
  populateScenarios: vi.fn(),
  showRecordingControls: vi.fn(),
  hideRecordingControls: vi.fn(),
  validateEnterButton: vi.fn(),
  updatePermissionStatus: vi.fn(),
  setPermissionsReady: vi.fn(),
  setSaveLocationSelected: vi.fn(),
  setFolderImportExpanded: vi.fn(),
  setFolderImportProgress: vi.fn(),
  updateFolderStatus: vi.fn(),
  updateSaveStatus: vi.fn(),
  updateSyncStatus: vi.fn(),
  resetUIForNewRecording: vi.fn(),
  showSetupModal: vi.fn(),
  updateRefPointButtonLabel: vi.fn(),
  setNewRefPointButtonVisible: vi.fn(),
  updateTrackingQuality: vi.fn(),
  hideTrackingQuality: vi.fn(),
}));
vi.mock('./ui/toast', () => ({
  initToast: vi.fn(),
  showToast: vi.fn(),
  TOAST_DURATION_ERROR: 5000,
}));
vi.mock('./ui/confirm-dialog', () => ({
  destroyConfirmDialog: vi.fn(),
  showConfirmDialog: vi.fn(),
}));
vi.mock('gps-plus-slam-app-framework/ar/replay-scene', () => ({
  initReplayScene: vi.fn(),
  disposeReplayScene: vi.fn(),
  toggleCameraMode: vi.fn(),
  getCameraMode: vi.fn().mockReturnValue('orbit'),
  getCameraFollower: vi.fn(),
}));
vi.mock('./storage/scenario-storage', () => ({
  // main.ts builds its store's storage from it at import.
  ScenarioWrappingStorageBackend: class {},
  initStorage: vi.fn().mockResolvedValue([]),
  getCurrentScenarioHandle: vi.fn(),
  setCurrentScenario: vi.fn(),
  startSession: vi.fn(),
  resetForNewSession: vi.fn(),
  clearRefPointsCacheForAllScenarios: vi.fn(),
}));
vi.mock('./storage/sync-manager', () => ({ createSyncManager: vi.fn() }));
vi.mock('./state/recorder-store', () => ({
  createRecorderStore: vi.fn().mockReturnValue({
    dispatch: vi.fn(),
    // Nothing incomplete: Enter AR is not blocked.
    getState: vi.fn().mockReturnValue({
      unfinishedSheet: { loaded: true, loadFailed: false, cards: [] },
    }),
    subscribe: vi.fn().mockReturnValue(() => {}),
    writeFrame: vi.fn().mockResolvedValue(undefined),
  }),
  startSession: vi.fn(),
  endSession: vi.fn(),
  add2dImage: vi.fn(),
  recordDepthSample: vi.fn(),
  recordQrDetection: vi.fn(),
}));
vi.mock('gps-plus-slam-app-framework/state/gps-event-coordinator', () => ({
  createGpsPositionHandler: vi.fn().mockReturnValue(() => {}),
  updateDeviceOrientation: vi.fn(),
  resetCoordinatorState: vi.fn(),
  extractOdomPosition: vi.fn().mockReturnValue([0, 0, 0]),
  extractOdomRotation: vi.fn().mockReturnValue([0, 0, 0, 1]),
}));
vi.mock('./state/recording-options', () => ({
  // main.ts also consumes the pure compassStoreOptions mapping — stubbed
  // inert here; its real logic is unit-tested in recording-options.test.ts.
  compassStoreOptions: () => ({}),
  loadRecordingOptions: vi.fn().mockReturnValue({
    // QR ENABLED — this file exercises the wired path.
    qr: { enabled: true, intervalMs: 125, captureSize: 1024 },
    images: { enabled: false, intervalMs: 1000, quality: 0.8 },
    depth: { enabled: false, intervalMs: 1000 },
    occupancy: { cellSizeM: 0.15 },
    visualization: {
      frameTiles: false,
      occupancyCubes: false,
      gpsAlignmentMarkers: true,
      compassCubes: false,
    },
    arSpaceCorrection: { applyEnabled: false },
    revisitCorrection: { enabled: false },
    arCrashIsolation: {
      enableDomOverlay: true,
      enableCameraAccess: true,
      enableDepthSensingFeature: true,
      enableCss3dRenderer: true,
      enableCameraTextureAcquisition: true,
      applyChromiumProjectionLayerWorkaround: false,
    },
  }),
}));
vi.mock('gps-plus-slam-app-framework/sensors/gps', () => ({
  startGpsWatch: vi.fn(),
  stopGpsWatch: vi.fn(),
  startOrientationWatch: vi.fn(),
  stopOrientationWatch: vi.fn(),
  requestOrientationPermission: vi.fn().mockResolvedValue(true),
}));
vi.mock('gps-plus-slam-app-framework/sensors/gps-error-handler', () => ({
  createGpsErrorHandler: vi.fn().mockReturnValue(() => {}),
}));
vi.mock('gps-plus-slam-app-framework/sensors/permission-checker', () => ({
  checkAllPermissions: vi.fn().mockResolvedValue({
    allMandatoryReady: false,
    geolocation: { granted: null, supported: true },
    camera: { granted: null, supported: true },
    webxr: { granted: null, supported: true },
    orientation: { granted: null, supported: true },
    fileSystem: { granted: null, supported: true },
  }),
  requestAllPermissions: vi.fn().mockResolvedValue({
    allMandatoryReady: false,
    geolocation: { granted: false, supported: true },
    camera: { granted: false, supported: true },
    webxr: { granted: false, supported: true },
    orientation: { granted: false, supported: true },
    fileSystem: { granted: false, supported: true },
  }),
  subscribePermissionChanges: vi.fn().mockReturnValue({ unsubscribe: vi.fn() }),
}));
vi.mock('gps-plus-slam-app-framework/visualization/gps-event-markers', () => ({
  gpsEventVisualizer: {
    setVisible: vi.fn(),
    clearAll: vi.fn(),
    setSceneSource: vi.fn(),
  },
}));
vi.mock(
  'gps-plus-slam-app-framework/visualization/leaflet-map-overlay',
  () => ({
    LeafletMapOverlay: vi.fn().mockImplementation(() => ({
      isVisible: vi.fn().mockReturnValue(false),
      toggle: vi.fn(),
      updatePosition: vi.fn(),
      setGpsPosition: vi.fn(),
      getGpsPosition: vi.fn().mockReturnValue(null),
      dispose: vi.fn(),
    })),
  })
);
vi.mock('./ui/hud-tracking-quality-subscriber', () => ({
  subscribeHudToTrackingQuality: vi.fn(() => vi.fn()),
}));
vi.mock('./replay/replay-handlers', () => ({
  createReplayHandlers: vi.fn().mockReturnValue({
    handleStartReplay: vi.fn(),
    handleStopReplay: vi.fn(),
    handleTogglePlayPause: vi.fn(),
    handleReplaySpeedChange: vi.fn(),
    handleToggleCameraMode: vi.fn(),
    handleReplayScenarioChange: vi.fn(),
    handleReplaySessionChange: vi.fn(),
    reset: vi.fn(),
  }),
}));
vi.mock('./ref-points/ref-point-handlers', () => ({
  createRefPointHandlers: vi.fn().mockReturnValue({
    handleMarkRefPoint: vi.fn(),
    handleImportKml: vi.fn(),
    checkNearbyRefPoint: vi.fn(),
    reset: vi.fn(),
  }),
}));
vi.mock('./recording/recording-session-handlers', () => ({
  createRecordingSessionHandlers: vi.fn().mockReturnValue({
    handleStartRecording: vi.fn(),
    handleStopRecording: vi.fn(),
    recordCaptureFailure: vi.fn(),
    recordCaptureSuccess: vi.fn(),
    recordWriteSuccess: vi.fn(),
    recordWriteFailure: vi.fn(),
    getCurrentSessionName: vi.fn().mockReturnValue(''),
    getPerfSampleWindow: () => perfWindow,
    getSessionLogText: mockGetSessionLogText,
    reset: vi.fn(),
  }),
}));
vi.mock('./recording/session-log-collector', async (importOriginal) => ({
  ...(await importOriginal<typeof SessionLogCollectorModule>()),
  loggerRingText: vi.fn(
    (_entries?: unknown, maxChars?: number) => `ring log, at most ${maxChars}`
  ),
}));
vi.mock('./storage/folder-manager', () => ({
  createFolderManager: vi.fn().mockReturnValue({
    handleOpenFolder: vi.fn(),
    handleScenarioChange: vi.fn(),
    reset: vi.fn(),
    setCurrentScenarioName: vi.fn(),
    setCachedOpfsScenarios: vi.fn(),
    loadAndDisplayRefPoints: vi.fn(),
    getCurrentScenarioName: vi.fn().mockReturnValue(''),
  }),
}));

// Import after all mocks are set up.
import {
  currentLogTextForTesting,
  handleEnterARForTesting,
  resetMainState,
} from './main';
import { initAR } from 'gps-plus-slam-app-framework/ar/webxr-session';
import { gpsEventVisualizer } from 'gps-plus-slam-app-framework/visualization/gps-event-markers';
import { loadRecordingOptions } from './state/recording-options';

describe('Live-QR wiring in live AR (qr.enabled)', () => {
  beforeEach(() => {
    resetMainState();
    vi.clearAllMocks();
    qrRecordingDisposers.length = 0;
    document.body.innerHTML = `
      <div id="app"></div>
      <div id="setup-modal"><h1 id="setup-title">Recorder</h1></div>
      <div id="controls"></div>
      <div id="replay-controls" class="hidden"></div>
      <div id="ref-point-picker-modal"></div>
    `;
  });

  it('passes the camera-frame callback to initAR and wires QR recording when enabled', async () => {
    await handleEnterARForTesting();

    // Camera-frame callback rides into initAR's callbacks struct (the
    // producer's frame feed) — since the setter fold this replaces the old
    // "setCameraFrameCallback called before initAR" ordering assertion.
    const callbacks = vi.mocked(initAR).mock.calls[0]?.[3];
    expect(typeof callbacks?.cameraFrame?.onFrame).toBe('function');

    // QR recording wired once, after AR init, with the expected options.
    expect(mockWireQrRecording).toHaveBeenCalledTimes(1);
    const opts = mockWireQrRecording.mock.calls[0]?.[0] as {
      store: unknown;
      getArWorldGroup: unknown;
      qr: { enabled: boolean; intervalMs: number; captureSize: number };
      setProducer: unknown;
    };
    expect(opts.store).toBeDefined();
    expect(opts.getArWorldGroup).toBe(mockGetArWorldGroup);
    expect(opts.qr).toEqual({
      enabled: true,
      intervalMs: 125,
      captureSize: 1024,
    });
    expect(typeof opts.setProducer).toBe('function');
  });

  // Why: the perf notes' QR capture cost comes only through this hook; a
  // hook that is not passed, or that feeds a window other than the session
  // handlers' current one, records notes with no QR timings at all.
  it("feeds each QR capture's GPU cost into the handlers' perf window", async () => {
    await handleEnterARForTesting();
    const opts = mockWireQrRecording.mock.calls[0]?.[0] as {
      onCaptureTiming?: (timing: {
        blitReadbackMs: number;
        flipCopyMs: number;
      }) => void;
    };
    expect(typeof opts.onCaptureTiming).toBe('function');
    opts.onCaptureTiming?.({ blitReadbackMs: 2.5, flipCopyMs: 1.25 });
    expect(perfWindow.qrCapture).toHaveBeenCalledTimes(1);
    expect(perfWindow.qrCapture).toHaveBeenCalledWith(3.75);
  });

  it('resetMainState disposes the QR recording wiring', async () => {
    await handleEnterARForTesting();
    expect(qrRecordingDisposers).toHaveLength(1);

    resetMainState();
    expect(qrRecordingDisposers[0]).toHaveBeenCalledTimes(1);
  });

  it('disposes the prior QR wiring when handleEnterAR re-enters', async () => {
    await handleEnterARForTesting();
    expect(qrRecordingDisposers[0]).not.toHaveBeenCalled();

    await handleEnterARForTesting();
    expect(qrRecordingDisposers[0]).toHaveBeenCalledTimes(1);
    expect(mockWireQrRecording).toHaveBeenCalledTimes(2);
  });

  // Why: with the revisit correction on, the QR debug cube and the cyan GPS
  // markers sit in AR space like the frame tiles; a drift correction must
  // re-place them too. They reach it only through its tile hook: QR's
  // debug-object hook, and the markers' scene source, whose group must be
  // the AR world group when the AR-space correction is off.
  it('routes the QR debug objects and the cyan markers to the revisit correction when it is on', async () => {
    // main.ts holds the object the mock returns at module load.
    const options = vi.mocked(loadRecordingOptions)();
    options.revisitCorrection.enabled = true;
    try {
      await handleEnterARForTesting();
      const opts = mockWireQrRecording.mock.calls[0]?.[0] as {
        onDebugObjectPlaced?: unknown;
      };
      expect(opts.onDebugObjectPlaced).toBe(mockRevisitPlaced);
      const source = vi.mocked(gpsEventVisualizer.setSceneSource).mock
        .calls[0]?.[0] as {
        getArWorldGroup: () => unknown;
        onFusedPlaced?: unknown;
      } | null;
      expect(source?.onFusedPlaced).toBe(mockRevisitPlaced);
      expect(source?.getArWorldGroup()).toBe(mockGetArWorldGroup());
    } finally {
      options.revisitCorrection.enabled = false;
    }
  });

  it('does not wire QR recording when the AR world group is unavailable', async () => {
    mockGetArWorldGroup.mockReturnValueOnce(null);
    await handleEnterARForTesting();
    expect(mockWireQrRecording).not.toHaveBeenCalled();
  });
});

// Why: a full session log is about 2 MB, more than Android's clipboard
// takes in one transaction; both Copy log surfaces read this one function,
// so it must ask the session handlers for the bounded text.
describe('Copy log text', () => {
  it('asks for the session log bounded to 200000 characters', () => {
    expect(currentLogTextForTesting()).toBe('session log, at most 200000');
  });

  // Why: outside a recording the logger's ring is copied instead, 100 lines
  // of up to 4096 characters: about 410000 characters at worst, so it needs
  // the same bound.
  it('asks for the logger ring bounded to 200000 characters outside a recording', () => {
    mockGetSessionLogText.mockReturnValueOnce(null);
    expect(currentLogTextForTesting()).toBe('ring log, at most 200000');
  });
});
