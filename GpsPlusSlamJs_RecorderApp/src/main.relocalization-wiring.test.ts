// @vitest-environment jsdom
/**
 * Integration tests for the relocalization feed wiring in main.ts.
 *
 * Why these tests matter:
 * The feed is what records every ARCore relocalization into the recording,
 * so it is wired on every Enter AR, with no setting that can switch it off.
 * These tests pin that it follows the current store, forgets across
 * tracking loss and origin resets, is torn down with the AR session (also
 * when a later Enter-AR step throws), and never keeps Enter AR from
 * finishing.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import './test-utils/main-module-stubs';

// ---------- hoisted mocks (need to be available before vi.mock factories) ----------

const { mockRecordingOptions } = vi.hoisted(() => ({
  // Shared mutable options object: main.ts keeps the returned reference.
  mockRecordingOptions: {
    qr: { enabled: false, intervalMs: 125, captureSize: 1024 },
    images: { enabled: false, intervalMs: 1000, quality: 0.8 },
    depth: { enabled: false, intervalMs: 1000 },
    occupancy: { cellSizeM: 0.15 },
    frameTileDisplay: { divisor: 2 },
    visualization: {
      frameTiles: true,
      occupancyCubes: true,
      gpsAlignmentMarkers: true,
      compassCubes: true,
    },
    arSpaceCorrection: { applyEnabled: false },
    revisitCorrection: { enabled: false },
  },
}));

// The store instance handed to createRecorderStore consumers; the feed must
// dispatch into exactly this object.
const { mockStore } = vi.hoisted(() => ({
  mockStore: {
    dispatch: vi.fn(),
    // Nothing incomplete: Enter AR is not blocked.
    // A plain function: the suite resets its mocks between tests.
    getState: () => ({
      unfinishedSheet: { loaded: true, loadFailed: false, cards: [] },
      // No recording is being loaded for a replay, so Enter AR is not refused.
      startScreen: { replay: 'none' },
    }),
    subscribe: vi.fn().mockReturnValue(() => {}),
  },
}));

// ---------- mocks for all main.ts dependencies ----------

const { mockFeed, mockStartRelocalizationFeed } = vi.hoisted(() => {
  const mockFeed = {
    frame: vi.fn(),
    forget: vi.fn(),
    isStopped: vi.fn(() => false),
    dispose: vi.fn(),
  };
  return {
    mockFeed,
    mockStartRelocalizationFeed: vi.fn((_options: unknown) => mockFeed),
  };
});

const { mockRevisitWiring, mockWireRevisitCorrection } = vi.hoisted(() => {
  const mockRevisitWiring = {
    onPlaced: undefined,
    onCapture: vi.fn(),
    onDepth: vi.fn(),
    dispose: vi.fn(),
  };
  return {
    mockRevisitWiring,
    mockWireRevisitCorrection: vi.fn((_deps: unknown) => mockRevisitWiring),
  };
});

vi.mock('./ar/wire-revisit-correction', () => ({
  wireRevisitCorrection: mockWireRevisitCorrection,
}));

vi.mock('gps-plus-slam-app-framework/ar/relocalization-feed', () => ({
  startRelocalizationFeed: mockStartRelocalizationFeed,
}));

vi.mock('gps-plus-slam-app-framework/ar/xr-frame-loop', () => ({
  registerXrFrameUpdate: vi.fn(() => vi.fn()),
}));

vi.mock('gps-plus-slam-app-framework/core', () => ({
  odometryTrackingRestarted: vi.fn((payload: unknown) => ({
    type: 'gpsData/odometryTrackingRestarted',
    payload,
  })),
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
  endARSession: vi.fn(),
  getScene: vi.fn().mockReturnValue({ name: 'scene' }),
  getCamera: vi.fn().mockReturnValue({ name: 'camera' }),
  getArWorldGroup: vi.fn().mockReturnValue({ name: 'ar-world' }),
  getDepthInfoFromFrame: vi.fn(),
  getImageCaptureFrameCount: vi.fn().mockReturnValue(0),
  getDepthSampleCount: vi.fn().mockReturnValue(0),
}));

// ---------- lightweight stubs for the rest of main.ts imports ----------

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
}));
vi.mock('./storage/sync-manager', () => ({
  createSyncManager: vi.fn(),
}));
vi.mock('./state/recorder-store', () => ({
  createRecorderStore: vi.fn(() => mockStore),
  startSession: vi.fn(),
  endSession: vi.fn(),
  add2dImage: vi.fn(),
  recordDepthSample: vi.fn(),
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
  loadRecordingOptions: vi.fn(() => mockRecordingOptions),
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
    setOpacityScale: vi.fn(),
    clearAll: vi.fn(),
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
    reset: vi.fn(),
  }),
}));
vi.mock('./recording/recording-session-handlers', () => ({
  createRecordingSessionHandlers: vi.fn().mockReturnValue({
    handleStartRecording: vi.fn(),
    handleStopRecording: vi.fn(),
    recordCaptureFailure: vi.fn(),
    reset: vi.fn(),
  }),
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

// Import after all mocks are set up
import { handleEnterARForTesting, resetMainState } from './main';
import { initAR } from 'gps-plus-slam-app-framework/ar/webxr-session';
import { showError } from './ui/hud';

/** The tracking group main.ts passed to the mocked initAR (setter fold). */
function getTrackingCallbacks() {
  const callbacks = vi.mocked(initAR).mock.calls[0]?.[3];
  expect(callbacks?.tracking).toBeDefined();
  return callbacks!.tracking!;
}

const setupDom = () => {
  document.body.innerHTML = `
    <div id="app"></div>
    <div id="setup-modal">
      <h1 id="setup-title">Recorder</h1>
    </div>
    <div id="controls"></div>
    <div id="replay-controls" class="hidden"></div>
    <div id="ref-point-picker-modal"></div>
  `;
};

describe('relocalization feed wiring', () => {
  // Why these tests matter: the feed is what records every ARCore
  // relocalization into the recording, so it runs by default; it must
  // dispatch into the page's store, forget across tracking loss and origin
  // resets (a recovery jump is not a relocalization), be torn down with
  // the AR session, and never keep Enter AR from finishing.
  beforeEach(() => {
    // Tear down the previous test's session first, so its feed's dispose
    // is not counted here.
    resetMainState();
    vi.clearAllMocks();
    mockStartRelocalizationFeed.mockImplementation(() => mockFeed);
    setupDom();
  });

  type FeedOptions = {
    getStore: () => unknown;
    beforeDispatch?: () => void;
  };
  const optionsOf = () =>
    mockStartRelocalizationFeed.mock.calls[0]?.[0] as FeedOptions;

  it('starts by default, dispatching into the current session store', async () => {
    await handleEnterARForTesting();
    expect(mockStartRelocalizationFeed).toHaveBeenCalledTimes(1);
    expect(optionsOf().getStore()).toBe(mockStore);
    // No QR fold this session: closing its burst is a no-op, never a throw.
    expect(() => optionsOf().beforeDispatch?.()).not.toThrow();
  });

  it('starts even when the options still hold the removed loop-closure switch ON', async () => {
    // Why this test matters: the removed "Detect + record loop closures"
    // switch used to suppress the feed while on. Options saved with it on
    // must never keep the feed off now, or those phones would silently
    // record no relocalizations.
    const legacy = mockRecordingOptions as typeof mockRecordingOptions & {
      loopClosureDebug?: { detectorEnabled: boolean };
    };
    legacy.loopClosureDebug = { detectorEnabled: true };
    try {
      await handleEnterARForTesting();
      expect(mockStartRelocalizationFeed).toHaveBeenCalledTimes(1);
    } finally {
      delete legacy.loopClosureDebug;
    }
  });

  it('forgets the earlier poses on tracking loss, recovery and an origin reset', async () => {
    await handleEnterARForTesting();
    const tracking = getTrackingCallbacks();
    tracking.onLost!();
    tracking.onRecovered!();
    (tracking.onRestarted! as (payload: unknown) => void)({});
    expect(mockFeed.forget).toHaveBeenCalledTimes(3);
  });

  it('is disposed on re-enter and on resetMainState', async () => {
    await handleEnterARForTesting();
    await handleEnterARForTesting();
    expect(mockFeed.dispose).toHaveBeenCalledTimes(1);
    resetMainState();
    expect(mockFeed.dispose).toHaveBeenCalledTimes(2);
  });

  it('is torn down when a later Enter-AR step throws', async () => {
    // Why this test matters: the catch in handleEnterAR ends the XR session,
    // but the resources registered BEFORE the throw (here the feed) live in
    // arSessionScope, which endARSession knows nothing about. Left running,
    // the feed would keep going against a dead session until the next Enter
    // AR disposed it.
    const { subscribeHudToTrackingQuality } =
      await import('./ui/hud-tracking-quality-subscriber');
    vi.mocked(subscribeHudToTrackingQuality).mockImplementationOnce(() => {
      throw new Error('post-init failure');
    });

    await handleEnterARForTesting();

    expect(mockStartRelocalizationFeed).toHaveBeenCalledTimes(1);
    expect(mockFeed.dispose).toHaveBeenCalledTimes(1);
  });

  it('a feed that fails to start never stops Enter AR', async () => {
    mockStartRelocalizationFeed.mockImplementation(() => {
      throw new Error('no frame loop');
    });
    await handleEnterARForTesting();
    // Enter AR went on to wire the tracking hooks, and they still work.
    const tracking = getTrackingCallbacks();
    expect(() => tracking.onLost!()).not.toThrow();
  });
});

describe('a render error in AR', () => {
  beforeEach(() => {
    resetMainState();
    vi.clearAllMocks();
    setupDom();
  });

  // Why this test matters: the framework keeps the session and a recording
  // running when a render throws, so all the user sees is a camera picture
  // without its markers. They must hear why, and that a running recording goes
  // on. The line also shows with no recording running, so it must not sound
  // as if one were.
  it('is told to the user on the status line', async () => {
    await handleEnterARForTesting();
    const callbacks = vi.mocked(initAR).mock.calls[0]?.[3];
    expect(showError).not.toHaveBeenCalled();
    callbacks!.onRenderError?.(new Error('no chunk'));
    expect(showError).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('A running recording goes on')
    );
  });
});

describe('revisit correction session end', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRecordingOptions.revisitCorrection.enabled = true;
    resetMainState();
    setupDom();
  });

  // Why: the setting is off by default and the feature is experimental; off
  // must create no worker and no per-frame hook, so an Enter AR with it off
  // must never reach the revisit wiring at all.
  it('is never wired when the setting is off', async () => {
    mockRecordingOptions.revisitCorrection.enabled = false;
    await handleEnterARForTesting();
    expect(mockWireRevisitCorrection).not.toHaveBeenCalled();
    const callbacks = vi.mocked(initAR).mock.calls[0]?.[3];
    expect(() =>
      callbacks!.onSessionEnd!({ requestedByApp: false })
    ).not.toThrow();
    expect(mockRevisitWiring.dispose).not.toHaveBeenCalled();
  });

  // Why: the worker and the re-placed tiles must stop when the AR session
  // ends (an Android back gesture included), not only at the next Enter AR,
  // which may never come.
  it('is disposed when the session ends', async () => {
    try {
      await handleEnterARForTesting();
      expect(mockWireRevisitCorrection).toHaveBeenCalledTimes(1);
      expect(mockRevisitWiring.dispose).not.toHaveBeenCalled();
      const callbacks = vi.mocked(initAR).mock.calls[0]?.[3];
      callbacks!.onSessionEnd!({ requestedByApp: false });
      expect(mockRevisitWiring.dispose).toHaveBeenCalledTimes(1);
    } finally {
      mockRecordingOptions.revisitCorrection.enabled = false;
    }
  });
});
