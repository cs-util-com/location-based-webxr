// @vitest-environment jsdom
/**
 * Integration tests for the replay mode wiring in main.ts.
 *
 * Why these tests matter:
 * These tests verify the glue between the start screen's list of recordings
 * and the replay orchestrator. Without them, the wiring correctness would only
 * be verifiable in a browser.
 *
 * Key acceptance criteria tested:
 * - Chosen recording -> zip bytes -> startReplayMode data flow
 * - A device without AR says so and offers the older recordings
 * - During a replay, navigation, the HUD menu and the debug wheel read the
 *   live store, not the replay controller's
 */

import { describe, it, expect, beforeEach, vi, type Mock } from 'vitest';
import './test-utils/main-module-stubs';

// The live store main.ts builds, a replay controller with a store of its
// own (it replays a recording, so it says it is recording), and what the
// page handed its views at start-up.
const { liveStore, replayStore, controller, wired } = vi.hoisted(() => {
  const storeOf = (isRecording: boolean) => ({
    dispatch: vi.fn(),
    getState: vi.fn(() => ({
      recording: { isRecording },
      routing: { currentScreen: 'setup' },
      startScreen: { older: { ignoreLoopClosures: false } },
    })),
    subscribe: vi.fn(() => () => {}),
  });
  const replayStore = storeOf(true);
  const wired: {
    navigationStore?: () => unknown;
    menu?: { isRecording: () => boolean };
    start?: {
      replay: (id: number) => Promise<void>;
      actions: { enterAr: () => Promise<void> };
    };
    wheel?: { store: unknown };
    sunCheck?: { store: unknown };
    permissionsChanged?: (result: unknown) => void;
  } = {};
  return {
    liveStore: storeOf(false),
    replayStore,
    controller: {
      getActionCount: vi.fn(() => 3),
      play: vi.fn(() => Promise.resolve()),
      getStore: vi.fn(() => replayStore),
    },
    wired,
  };
});

// Mock all the heavy dependencies to isolate the wiring logic
vi.mock('./replay/replay-mode', () => ({
  startReplayMode: vi.fn(() => Promise.resolve(controller)),
}));
// The start screen's own drawing has its tests; here it hands back what a tap
// on "Replay" does.
vi.mock('./ui/start-screen-mount', () => ({
  mountStart: vi.fn((deps: NonNullable<typeof wired.start>) => {
    wired.start = deps;
    return null;
  }),
}));
const { entryOf } = vi.hoisted(() => ({ entryOf: vi.fn() }));
vi.mock('./ui/older-recordings', () => ({
  createOlderRecordings: () => ({ entryOf, stop: vi.fn() }),
}));
vi.mock('./ui/hud-overflow-menu', () => ({
  // Read by the `keepOut` that main.ts hands over; a missing export throws.
  HUD_MENU_KEEP_OUT_IDS: [],
  createHudOverflowMenu: vi.fn((deps: { isRecording: () => boolean }) => {
    wired.menu = deps;
    return {};
  }),
}));
vi.mock('./ui/hud-debug-wheel', () => ({
  createDebugWheel: vi.fn((deps: { store: unknown }) => {
    wired.wheel = deps;
    return { attach: vi.fn(), setOpen: vi.fn(), showSunCheck: vi.fn() };
  }),
}));
vi.mock('./ar/recorder-sun-check', () => ({
  createRecorderSunCheck: vi.fn((deps: { store: unknown }) => {
    wired.sunCheck = deps;
    return { setEnabled: vi.fn() };
  }),
  attachSunCheckToSession: vi.fn(),
}));
vi.mock('gps-plus-slam-app-framework/ar/replay-scene', () => ({
  initReplayScene: vi.fn(),
  disposeReplayScene: vi.fn(),
  toggleCameraMode: vi.fn(),
  getCameraMode: vi.fn().mockReturnValue('orbit'),
}));

// Mock infrastructure modules to avoid side effects

vi.mock('./ui/hud', () => ({
  initUI: vi.fn(),
  showError: vi.fn(),
  updateStatus: vi.fn(),
  updateArInfo: vi.fn(),
  updateGpsInfo: vi.fn(),
  showRecordingControls: vi.fn(),
  hideRecordingControls: vi.fn(),
  updateSyncStatus: vi.fn(),
  resetUIForNewRecording: vi.fn(),
  showSetupModal: vi.fn(),
  hideSetupModal: vi.fn(),
  updateRefPointButtonLabel: vi.fn(),
  setNewRefPointButtonVisible: vi.fn(),
  updateTrackingQuality: vi.fn(),
  hideTrackingQuality: vi.fn(),
}));
vi.mock('./ui/toast', () => ({
  initToast: vi.fn(),
  showToast: vi.fn(),
}));
vi.mock('gps-plus-slam-app-framework/ar/webxr-session', () => ({
  initAR: vi.fn(),
  getCurrentArPose: vi.fn(),
  applyAlignmentMatrix: vi.fn(),
  startImageCapture: vi.fn(),
  stopImageCapture: vi.fn(),
  startDepthCapture: vi.fn(),
  stopDepthCapture: vi.fn(),
  getScene: vi.fn(),
  getCamera: vi.fn(),
  getArWorldGroup: vi.fn(),
  getImageCaptureFrameCount: vi.fn(),
  getDepthSampleCount: vi.fn(),
}));
vi.mock('gps-plus-slam-js', () => ({
  odometryTrackingRestarted: vi.fn((payload: unknown) => ({
    type: 'gpsData/odometryTrackingRestarted',
    payload,
  })),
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
  createRecorderStore: vi.fn(() => liveStore),
  startSession: vi.fn(),
  endSession: vi.fn(),
  add2dImage: vi.fn(),
  recordDepthSample: vi.fn(),
}));
vi.mock('gps-plus-slam-app-framework/sensors/gps', () => ({
  startGpsWatch: vi.fn(),
  stopGpsWatch: vi.fn(),
  startOrientationWatch: vi.fn(),
  stopOrientationWatch: vi.fn(),
  requestOrientationPermission: vi.fn(),
}));
vi.mock('gps-plus-slam-app-framework/sensors/permission-checker', () => ({
  checkAllPermissions: vi.fn(),
  requestAllPermissions: vi.fn(),
  subscribePermissionChanges: vi.fn().mockReturnValue({ unsubscribe: vi.fn() }),
}));
vi.mock('gps-plus-slam-app-framework/state/gps-event-coordinator', () => ({
  createGpsPositionHandler: vi.fn(),
  updateDeviceOrientation: vi.fn(),
  resetCoordinatorState: vi.fn(),
  extractOdomPosition: vi.fn(),
  extractOdomRotation: vi.fn(),
}));
vi.mock('gps-plus-slam-app-framework/visualization/gps-event-markers', () => ({
  gpsEventVisualizer: {},
}));
vi.mock('gps-plus-slam-app-framework/visualization/camera-follower', () => ({
  createCameraFollower: vi.fn().mockReturnValue({
    object3D: { name: 'camera-follower' }, // matches SCENE_NODE.CAMERA_FOLLOWER
    update: vi.fn(),
    dispose: vi.fn(),
  }),
}));
vi.mock('gps-plus-slam-app-framework/visualization/gps-compass-cubes', () => ({
  createGpsCompassCubes: vi.fn(),
}));
vi.mock(
  'gps-plus-slam-app-framework/visualization/leaflet-map-overlay',
  () => ({
    LeafletMapOverlay: vi.fn(),
  })
);
vi.mock('./state/recording-options', () => ({
  // main.ts also consumes the pure compassStoreOptions mapping — stubbed
  // inert here; its real logic is unit-tested in recording-options.test.ts.
  compassStoreOptions: () => ({}),
  loadRecordingOptions: vi.fn().mockReturnValue({
    qr: { enabled: false, intervalMs: 125, captureSize: 1024 },
    images: {
      enabled: true,
      intervalMs: 2000,
      quality: 0.7,
      resolutionDivisor: 1,
    },
    depth: { enabled: true, intervalMs: 1000, gridSize: 3 },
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

// Import after all mocks are set up
import {
  checkAllPermissions,
  subscribePermissionChanges,
} from 'gps-plus-slam-app-framework/sensors/permission-checker';
import { stopGpsWatch } from 'gps-plus-slam-app-framework/sensors/gps';
import { initReplayUI } from './ui/replay-ui';
import { hideSetupModal, showError, updateStatus } from './ui/hud';
import { initAR } from 'gps-plus-slam-app-framework/ar/webxr-session';
import {
  initialStartScreenState,
  permissionsRead,
  scanGivenUp,
  startScreenReducer,
} from './state/start-screen-slice';
import { initNavigation } from './ui/navigation';
import { startReplayMode } from './replay/replay-mode';

// The debug wheel mounts only with `?debug=1`, read when main.ts starts.
window.history.replaceState(null, '', '/?debug=1');

vi.mocked(initNavigation).mockImplementation((_handlers, getStore) => {
  wired.navigationStore = getStore as () => unknown;
});

vi.mocked(subscribePermissionChanges).mockImplementation((onChange) => {
  wired.permissionsChanged = onChange as (result: unknown) => void;
  return { unsubscribe: vi.fn() };
});

const NO_AR = {
  webxr: { supported: false },
  geolocation: { granted: false },
  camera: { granted: false },
  deviceOrientation: { granted: false },
  allMandatoryReady: false,
};

/** Start the page on a browser without WebXR, so it enters replay mode. */
async function startPageInReplayMode(): Promise<void> {
  (checkAllPermissions as Mock).mockResolvedValue(NO_AR);
  // Dynamically import main to trigger the main() call (once per file).
  await import('./main');
  // 15 s: the dynamic main.ts import above transitively pulls in three.js
  // and the framework, which under full-suite parallel load alone can take
  // several seconds.
  await vi.waitFor(() => expect(wired.start).toBeDefined(), {
    timeout: 15_000,
  });
}

describe('main.ts replay mode wiring', () => {
  beforeEach(() => {
    vi.clearAllMocks();

    // Set up minimal DOM
    document.body.innerHTML = `
      <div id="app"></div>
      <div id="hud-pill"><div class="hud-pill-head"></div></div>
      <div id="hud-info"></div>
      <div id="status"></div>
      <div id="setup-modal">
        <h1 id="setup-title">Recorder</h1>
      </div>
      <div id="controls"></div>
      <div id="replay-controls" class="hidden"></div>
      <div id="ref-point-picker-modal"></div>
    `;
  });

  // 30 s test budget to match the generous waitFor below (load-dependent).
  it(
    'switches to replay mode when WebXR is not supported',
    { timeout: 30_000 },
    async () => {
      // Simulate WebXR not available
      await startPageInReplayMode();

      // Poll for the last call of the replay branch instead of a fixed wait;
      // 15 s as above.
      await vi.waitFor(
        () => expect(liveStore.dispatch).toHaveBeenCalledWith(scanGivenUp()),
        { timeout: 15_000 }
      );

      expect(initReplayUI).toHaveBeenCalledWith(
        expect.objectContaining({
          onPlayPause: expect.any(Function),
          onSpeedChange: expect.any(Function),
          onCameraToggle: expect.any(Function),
        })
      );

      // Verify status updated for replay mode
      expect(updateStatus).toHaveBeenCalledWith(
        expect.stringContaining('Replay mode')
      );

      // The start screen reads from this that recording is off here, says
      // why, and offers the older recordings.
      expect(liveStore.dispatch).toHaveBeenCalledWith(
        permissionsRead(NO_AR as never)
      );

      // The GPS warm-up watch must be stopped when entering
      // replay mode to avoid draining battery on mobile devices.
      expect(stopGpsWatch).toHaveBeenCalled();
    }
  );
  // Why this test matters: the recorder keeps one live store and resets it
  // per recording; a replay builds a store of its own inside the replay
  // controller. Navigation, the HUD menu's recording check and the debug
  // wheel are wired at start-up and must keep reading the live store while
  // a replay plays: the replay's store says it is recording, so a view
  // pointed at it would show the HUD as recording and send Back into the
  // recording guard. A replay through the page's own entry points pins it.
  it(
    'keeps navigation, the HUD menu and the debug wheel on the live store during a replay',
    { timeout: 30_000 },
    async () => {
      const recording = {
        getFile: () =>
          Promise.resolve({
            arrayBuffer: () => Promise.resolve(new ArrayBuffer(4)),
          }),
      };
      entryOf.mockReturnValue({
        filename: 'recording-1.zip',
        date: null,
        fileHandle: recording,
      });
      await startPageInReplayMode();

      await wired.start!.replay(7);
      expect(entryOf).toHaveBeenCalledWith(7);
      expect(controller.play).toHaveBeenCalledWith(1);
      expect(startReplayMode).toHaveBeenCalledTimes(1);

      expect(wired.navigationStore?.()).toBe(liveStore);
      expect(replayStore.getState().recording.isRecording).toBe(true);
      expect(wired.menu?.isRecording()).toBe(false);
      expect(wired.wheel?.store).toBe(liveStore);
      expect(wired.sunCheck?.store).toBe(liveStore);
    }
  );

  // Why this test matters: the permissions are checked again whenever the page
  // gets the focus. Once the page gave up recording, a check that now finds AR
  // must not say "Ready" above a page that only replays.
  it(
    'does not say it is ready once it gave up recording',
    { timeout: 30_000 },
    async () => {
      await startPageInReplayMode();
      await vi.waitFor(() => expect(wired.permissionsChanged).toBeDefined(), {
        timeout: 15_000,
      });
      const before = liveStore.getState();
      const checkedWith = (recordingGivenUp: boolean) => {
        vi.mocked(updateStatus).mockClear();
        liveStore.getState.mockReturnValueOnce({
          ...before,
          startScreen: { ...initialStartScreenState, recordingGivenUp },
        } as never);
        wired.permissionsChanged!({ ...NO_AR, allMandatoryReady: true });
      };

      checkedWith(true);
      expect(updateStatus).not.toHaveBeenCalled();
      checkedWith(false);
      expect(updateStatus).toHaveBeenCalledWith('Ready - Configure scenario');
    }
  );

  // Why this test matters: the same check runs on the page after a recording.
  // "Configure scenario" above a finished recording is wrong there.
  it(
    'says it is ready on the start screen only',
    { timeout: 30_000 },
    async () => {
      await startPageInReplayMode();
      await vi.waitFor(() => expect(wired.permissionsChanged).toBeDefined(), {
        timeout: 15_000,
      });
      vi.mocked(updateStatus).mockClear();
      liveStore.getState.mockReturnValueOnce({
        ...liveStore.getState(),
        startScreen: { ...initialStartScreenState, recordingGivenUp: false },
        routing: { currentScreen: 'summary' },
      } as never);
      wired.permissionsChanged!({ ...NO_AR, allMandatoryReady: true });
      expect(updateStatus).not.toHaveBeenCalled();
    }
  );

  // Why this test matters: a long recording loads for seconds, with the start
  // screen still there. A second replay, AR or a recording started meanwhile
  // would run in the same page beside the first.
  it(
    'starts nothing else while a recording is loading, and frees the screen when that fails',
    { timeout: 30_000 },
    async () => {
      await startPageInReplayMode();
      const main = await import('./main');
      let start = initialStartScreenState;
      const before = liveStore.getState();
      const state = () => ({ ...before, startScreen: start });
      liveStore.getState.mockImplementation(state);
      liveStore.dispatch.mockImplementation(
        (action: Parameters<typeof startScreenReducer>[1]) => {
          start = startScreenReducer(start, action);
        }
      );
      let fail!: (err: Error) => void;
      entryOf.mockReturnValue({
        filename: 'long.zip',
        date: null,
        fileHandle: {
          getFile: () => new Promise((_, reject) => (fail = reject)),
        },
      });

      const first = wired.start!.replay(7);
      expect(start.replay).toBe('loading');
      await wired.start!.replay(8);
      expect(entryOf).toHaveBeenCalledExactlyOnceWith(7);
      await expect(main.handleEnterARForTesting()).rejects.toThrow(
        'Loading the recording.'
      );
      // Refused, so the start screen stays with the reason.
      await wired.start!.actions.enterAr();
      expect(hideSetupModal).not.toHaveBeenCalled();
      await main.handleStartTapForTesting();
      expect(showError).toHaveBeenLastCalledWith('Loading the recording.');
      expect(initAR).not.toHaveBeenCalled();

      fail(new Error('broken'));
      await first;
      expect(start.replay).toBe('none');
      expect(start.problem).toContain('could not be replayed');

      entryOf.mockReturnValue({
        filename: 'good.zip',
        date: null,
        fileHandle: {
          getFile: () =>
            Promise.resolve({
              arrayBuffer: () => Promise.resolve(new ArrayBuffer(4)),
            }),
        },
      });
      await wired.start!.replay(9);
      expect(controller.play).toHaveBeenCalledTimes(1);
      expect(start.replay).toBe('none');

      entryOf.mockReturnValue(null);
      await wired.start!.replay(10);
      expect(start.replay).toBe('none');
      expect(start.problem).toContain('no longer there');
    }
  );
});
