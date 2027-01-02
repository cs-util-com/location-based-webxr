// @vitest-environment jsdom
/**
 * Integration tests for `handleToggleMap` (main.ts): initial GPS position
 * seeding and post-toggle map marker / trajectory refreshes.
 *
 * Why these tests matter:
 * - Before `mapOverlay.toggle()`, `seedMapGpsPosition` must seed a freshly
 *   created overlay with the last GPS fix from the store (if any) so the
 *   minimap centers right away instead of waiting for the next GPS tick, and
 *   must leave an existing position untouched on later toggles.
 * - After `mapOverlay.toggle()`, `handleToggleMap` must refresh the ref-point
 *   map markers and trajectory whenever the map ends up visible, because the
 *   overlay creates its inner Leaflet map only inside `show()`; refreshing
 *   before `toggle()` ran against a null map and left the AR minimap empty for
 *   a whole recording. These tests also pin the re-show path, which matters in
 *   store-event-free phases (AR_READY has no GPS watch, so the wirer's
 *   subscriber never fires).
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import './test-utils/main-module-stubs';

// ---------- hoisted mocks (need to be available before vi.mock factories) ----------

const {
  mockGetScene,
  mockGetCamera,
  mockLeafletOverlayInstances,
  mockStoreGetState,
} = vi.hoisted(() => {
  const mockScene = { name: 'scene' };
  const mockCamera = { name: 'camera' };
  return {
    mockGetScene: vi.fn().mockReturnValue(mockScene),
    mockGetCamera: vi.fn().mockReturnValue(mockCamera),
    mockStoreGetState: vi.fn<() => Record<string, unknown>>(),
    // Every LeafletMapOverlay the module under test constructs, so tests
    // can assert against the exact instance handleToggleMap used.
    mockLeafletOverlayInstances: [] as Array<{
      isVisible: ReturnType<typeof vi.fn<() => boolean>>;
      toggle: ReturnType<typeof vi.fn>;
      setGpsPosition: ReturnType<typeof vi.fn>;
      getGpsPosition: ReturnType<typeof vi.fn>;
      getLeafletMap: ReturnType<typeof vi.fn>;
      updatePosition: ReturnType<typeof vi.fn>;
      dispose: ReturnType<typeof vi.fn>;
    }>,
  };
});

// ---------- mocks for all main.ts dependencies ----------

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
  getScene: mockGetScene,
  getCamera: mockGetCamera,
  getArWorldGroup: vi.fn().mockReturnValue({ name: 'ar-world' }),
  getImageCaptureFrameCount: vi.fn().mockReturnValue(0),
  getDepthSampleCount: vi.fn().mockReturnValue(0),
}));

// ---------- lightweight stubs for the rest of main.ts imports ----------

vi.mock('gps-plus-slam-js', () => ({
  odometryTrackingRestarted: vi.fn((payload: unknown) => ({
    type: 'gpsData/odometryTrackingRestarted',
    payload,
  })),
}));

import { wireRefPointViews } from './ui/ref-point-view-wiring';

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

import { showError } from './ui/hud';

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
  createRecorderStore: vi.fn().mockReturnValue({
    dispatch: vi.fn(),
    // Nothing incomplete: Enter AR is not blocked.
    getState: mockStoreGetState,
    subscribe: vi.fn().mockReturnValue(() => {}),
  }),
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
  loadRecordingOptions: vi.fn().mockReturnValue({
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
    setOpacityScale: vi.fn(),
    clearAll: vi.fn(),
  },
}));
vi.mock(
  'gps-plus-slam-app-framework/visualization/leaflet-map-overlay',
  () => ({
    // Stateful visibility and GPS position so toggle → show → hide → show
    // sequences behave like the real overlay (which refuses to show without
    // a GPS position and persists its Leaflet map across hides).
    // A regular function (not an arrow) so `new LeafletMapOverlay(...)` works.
    LeafletMapOverlay: vi.fn().mockImplementation(function () {
      let visible = false;
      let gpsPosition: { lat: number; lng: number } | null = null;
      const instance = {
        isVisible: vi.fn(() => visible),
        toggle: vi.fn(() => {
          if (visible) {
            visible = false;
          } else if (gpsPosition) {
            visible = true;
          }
        }),
        setGpsPosition: vi.fn((lat: number, lng: number) => {
          gpsPosition = { lat, lng };
        }),
        getGpsPosition: vi.fn(() => gpsPosition),
        getLeafletMap: vi.fn().mockReturnValue(null),
        updatePosition: vi.fn(),
        dispose: vi.fn(),
      };
      mockLeafletOverlayInstances.push(instance);
      return instance;
    }),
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
const mockRefreshMap = vi.hoisted(() => vi.fn());
vi.mock('./recording/recording-session-handlers', () => ({
  createRecordingSessionHandlers: vi.fn().mockReturnValue({
    handleStartRecording: vi.fn(),
    handleStopRecording: vi.fn(),
    recordCaptureFailure: vi.fn(),
    refreshMap: mockRefreshMap,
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
import {
  handleEnterARForTesting,
  handleToggleMapForTesting,
  resetMainState,
} from './main';

/** The ref-point view wiring instance created by the last Enter AR. */
function lastRefPointViews(): { refreshMapMarkers: ReturnType<typeof vi.fn> } {
  const results = vi.mocked(wireRefPointViews).mock.results;
  const last = results[results.length - 1];
  if (!last || last.type !== 'return') {
    throw new Error('wireRefPointViews was not called');
  }
  return last.value as unknown as {
    refreshMapMarkers: ReturnType<typeof vi.fn>;
  };
}

describe('map-toggle → ref-point marker refresh wiring', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockLeafletOverlayInstances.length = 0;
    mockStoreGetState.mockReturnValue({
      unfinishedSheet: { loaded: true, loadFailed: false, cards: [] },
      // No recording is being loaded for a replay, so Enter AR is not refused.
      startScreen: { replay: 'none' },
      gpsData: {
        gpsEvents: {
          gpsPositions: [{ latitude: 47.37, longitude: 8.54 }],
        },
      },
    });
    resetMainState();

    document.body.innerHTML = `
      <div id="app"></div>
      <div id="setup-modal">
        <h1 id="setup-title">Recorder</h1>
      </div>
      <div id="controls"></div>
      <div id="replay-controls" class="hidden"></div>
      <div id="ref-point-picker-modal"></div>
    `;
  });

  /**
   * Why this test matters:
   * The overlay creates its inner Leaflet map only inside show() (called by
   * toggle()), so a refresh that runs before toggle() always sees a null map
   * and draws nothing — the exact 2026-07-06 round-4 bug where the live
   * minimap stayed empty despite the imported ref points sitting in the
   * store. The refresh must run AFTER toggle() made the map visible.
   */
  it('first toggle refreshes ref-point markers AFTER the overlay was toggled visible', async () => {
    await handleEnterARForTesting();
    const refPointViews = lastRefPointViews();

    handleToggleMapForTesting();

    const overlay = mockLeafletOverlayInstances[0];
    expect(overlay).toBeDefined();
    expect(overlay!.toggle).toHaveBeenCalledTimes(1);
    expect(refPointViews.refreshMapMarkers).toHaveBeenCalledTimes(1);
    const toggleOrder = overlay!.toggle.mock.invocationCallOrder[0]!;
    const refreshOrder =
      refPointViews.refreshMapMarkers.mock.invocationCallOrder[0]!;
    expect(refreshOrder).toBeGreaterThan(toggleOrder);
  });

  /**
   * Why this test matters:
   * Phases without store events (AR_READY has no GPS watch → no dispatches)
   * cannot rely on the wirer's store subscriber to draw after a re-show, so
   * every toggle that ends visible must refresh — while a toggle that hides
   * the map must not.
   */
  it('re-show refreshes again; hiding does not refresh', async () => {
    await handleEnterARForTesting();
    const refPointViews = lastRefPointViews();

    handleToggleMapForTesting(); // show
    expect(refPointViews.refreshMapMarkers).toHaveBeenCalledTimes(1);

    handleToggleMapForTesting(); // hide
    expect(refPointViews.refreshMapMarkers).toHaveBeenCalledTimes(1);

    handleToggleMapForTesting(); // re-show
    expect(refPointViews.refreshMapMarkers).toHaveBeenCalledTimes(2);
    // Still the same overlay instance — the map persists across hide/show.
    expect(mockLeafletOverlayInstances).toHaveLength(1);
  });

  /**
   * Why this test matters:
   * The trajectory is not redrawn on GPS ticks while the map is hidden, so a
   * map shown again would show a stale path until the next tick. Every show
   * must ask for one redraw, after toggle() made the map visible; a hide
   * must not.
   */
  it('each show redraws the trajectory once after the toggle; hiding does not', async () => {
    await handleEnterARForTesting();

    handleToggleMapForTesting(); // show
    expect(mockRefreshMap).toHaveBeenCalledTimes(1);
    const overlay = mockLeafletOverlayInstances[0]!;
    expect(mockRefreshMap.mock.invocationCallOrder[0]!).toBeGreaterThan(
      overlay.toggle.mock.invocationCallOrder[0]!
    );

    handleToggleMapForTesting(); // hide
    expect(mockRefreshMap).toHaveBeenCalledTimes(1);

    handleToggleMapForTesting(); // re-show
    expect(mockRefreshMap).toHaveBeenCalledTimes(2);
  });

  /**
   * Why this test matters:
   * Before AR the scene/camera are unavailable; the toggle must surface the
   * "enter AR first" error and must not attempt a marker refresh.
   */
  it('toggle before AR shows an error and refreshes nothing', () => {
    mockGetScene.mockReturnValueOnce(null);

    handleToggleMapForTesting();

    expect(showError).toHaveBeenCalledWith(
      'Enter AR session before using the map'
    );
    expect(mockLeafletOverlayInstances).toHaveLength(0);
  });

  /**
   * Why this test matters:
   * The map overlay is created lazily on the first toggle, after GPS fixes
   * may already be in the store. Seeding the overlay with the latest fix
   * before toggle() centers the minimap right away instead of waiting for
   * the next GPS tick, and once the overlay has a position it is not
   * overwritten on later toggles.
   */
  it('first toggle with a known GPS fix seeds the overlay before toggling', async () => {
    mockStoreGetState.mockReturnValue({
      unfinishedSheet: { loaded: true, loadFailed: false, cards: [] },
      // No recording is being loaded for a replay, so Enter AR is not refused.
      startScreen: { replay: 'none' },
      gpsData: {
        gpsEvents: {
          gpsPositions: [
            { latitude: 47.1, longitude: 8.2 },
            { latitude: 47.37, longitude: 8.54 },
          ],
        },
      },
    });
    await handleEnterARForTesting();

    handleToggleMapForTesting();

    const overlay = mockLeafletOverlayInstances[0]!;
    expect(overlay.setGpsPosition).toHaveBeenCalledTimes(1);
    expect(overlay.setGpsPosition).toHaveBeenCalledWith(47.37, 8.54);
    expect(overlay.setGpsPosition.mock.invocationCallOrder[0]!).toBeLessThan(
      overlay.toggle.mock.invocationCallOrder[0]!
    );

    // Once the overlay already holds a position, a later toggle leaves it alone.
    handleToggleMapForTesting();
    expect(overlay.setGpsPosition).toHaveBeenCalledTimes(1);
  });

  /**
   * Why this test matters:
   * Opening the map before any GPS fix has arrived must skip seeding
   * cleanly and still invoke toggle(); because the overlay requires a GPS
   * position to show, it stays hidden and does not trigger a refresh.
   */
  it('first toggle with no GPS fix skips seeding, calls toggle and stays hidden', async () => {
    mockStoreGetState.mockReturnValue({
      unfinishedSheet: { loaded: true, loadFailed: false, cards: [] },
      // No recording is being loaded for a replay, so Enter AR is not refused.
      startScreen: { replay: 'none' },
      gpsData: { gpsEvents: { gpsPositions: [] } },
    });
    await handleEnterARForTesting();

    handleToggleMapForTesting();

    const overlay = mockLeafletOverlayInstances[0]!;
    expect(overlay.setGpsPosition).not.toHaveBeenCalled();
    expect(overlay.toggle).toHaveBeenCalledTimes(1);
    expect(overlay.isVisible()).toBe(false);
    expect(mockRefreshMap).not.toHaveBeenCalled();
  });
});
