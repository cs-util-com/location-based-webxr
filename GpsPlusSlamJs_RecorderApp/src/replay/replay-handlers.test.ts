/**
 * Replay Handlers Tests
 *
 * Why these tests matter:
 * The replay handlers module encapsulates all replay-mode state and
 * event handlers extracted from main.ts (Finding #7 decomposition).
 * These tests verify each handler's behavior in isolation, ensuring
 * the extraction preserves the exact same behavior as the original.
 *
 * @vitest-environment jsdom
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { ReplayModeController } from './replay-mode';
import type { SessionEntry } from '../storage/recording-discovery';
import type { RecorderStore } from '../state/recorder-store';

// ── Hoisted mocks ──────────────────────────────────────────────────────

const { mockStartReplayMode, mockReplayController, mockReplayStore } =
  vi.hoisted(() => {
    const mockReplayStore = {
      getState: vi.fn().mockReturnValue({}),
      subscribe: vi.fn().mockReturnValue(() => {}),
      dispatch: vi.fn(),
      replaceReducer: vi.fn(),
      writeFrame: vi.fn(),
      writeSessionMetadata: vi.fn(),
    } as unknown as RecorderStore;

    const mockReplayController: ReplayModeController = {
      play: vi.fn().mockResolvedValue(undefined),
      pause: vi.fn(),
      resume: vi.fn().mockResolvedValue(undefined),
      setSpeed: vi.fn(),
      getState: vi.fn().mockReturnValue('idle' as const),
      getStore: vi.fn().mockReturnValue(mockReplayStore),
      getActionCount: vi.fn().mockReturnValue(42),
      setMapOverlay: vi.fn(),
      dispose: vi.fn(),
    };

    const mockStartReplayMode = vi.fn().mockResolvedValue(mockReplayController);

    return { mockStartReplayMode, mockReplayController, mockReplayStore };
  });

// ── Module mocks ───────────────────────────────────────────────────────

vi.mock('./replay-mode', () => ({
  startReplayMode: mockStartReplayMode,
}));

vi.mock('../ui/replay-ui', () => ({
  updateReplayProgress: vi.fn(),
  showReplayControls: vi.fn(),
  hideReplayControls: vi.fn(),
  updatePlayPauseButton: vi.fn(),
  updateCameraModeButton: vi.fn(),
}));

vi.mock('../ui/hud', () => ({
  hideSetupModal: vi.fn(),
  showError: vi.fn(),
  showSetupModal: vi.fn(),
  updateStatus: vi.fn(),
}));

vi.mock('../ui/toast', () => ({
  showToast: vi.fn(),
  TOAST_DURATION_ERROR: 8000,
}));

const { mockMapOverlay, MockMapOverlayConstructor } = vi.hoisted(() => {
  const overlay = {
    toggle: vi.fn(),
    setGpsPosition: vi.fn(),
    isVisible: vi.fn().mockReturnValue(false),
    getGpsPosition: vi.fn().mockReturnValue(null),
    dispose: vi.fn(),
  };
  // Use a class so `new MapOverlay(...)` works in the production code
  class MockMapOverlay {
    toggle = overlay.toggle;
    setGpsPosition = overlay.setGpsPosition;
    isVisible = overlay.isVisible;
    getGpsPosition = overlay.getGpsPosition;
    dispose = overlay.dispose;
    constructor(..._args: unknown[]) {
      MockMapOverlay._constructorSpy(..._args);
    }
    static _constructorSpy = vi.fn();
  }
  return { mockMapOverlay: overlay, MockMapOverlayConstructor: MockMapOverlay };
});

vi.mock(
  'gps-plus-slam-app-framework/visualization/leaflet-map-overlay',
  () => ({
    LeafletMapOverlay: MockMapOverlayConstructor,
  })
);

vi.mock('gps-plus-slam-app-framework/ar/replay-scene', () => ({
  toggleCameraMode: vi.fn(),
  getCameraMode: vi.fn().mockReturnValue('orbit'),
  getCameraFollower: vi.fn().mockReturnValue(null),
  getReplayState: vi.fn().mockReturnValue(null),
}));

vi.mock('gps-plus-slam-app-framework/utils/logger', () => ({
  createLogger: () => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }),
}));

// ── Imports (after mocks) ──────────────────────────────────────────────

import { createReplayHandlers, type ReplayHandlers } from './replay-handlers';
import {
  hideReplayControls,
  showReplayControls,
  updatePlayPauseButton,
  updateCameraModeButton,
} from '../ui/replay-ui';
import {
  hideSetupModal,
  showError,
  showSetupModal,
  updateStatus,
} from '../ui/hud';
import {
  toggleCameraMode,
  getCameraMode,
  getCameraFollower,
  getReplayState,
} from 'gps-plus-slam-app-framework/ar/replay-scene';
import type { ReplaySceneState } from 'gps-plus-slam-app-framework/ar/replay-scene';
import type { Object3D } from 'three';
import type { CombinedRootState } from '../state/recorder-store';

// ── Helpers ────────────────────────────────────────────────────────────

function createMockSessionEntry(
  filename: string,
  date: Date | null = null
): SessionEntry {
  return {
    filename,
    fileHandle: {
      kind: 'file' as const,
      name: filename,
      getFile: vi.fn().mockResolvedValue({
        arrayBuffer: vi.fn().mockResolvedValue(new ArrayBuffer(8)),
      }),
    } as unknown as FileSystemFileHandle,
    date,
  };
}

// ── Test suites ────────────────────────────────────────────────────────

describe('createReplayHandlers', () => {
  let handlers: ReplayHandlers;

  beforeEach(() => {
    vi.clearAllMocks();
    handlers = createReplayHandlers();
  });

  // Why: The factory must return an object with all required handler functions
  // and state accessors, matching the contract used by main.ts.
  it('should return all handler functions and state accessors', () => {
    expect(handlers.startReplayForEntry).toBeTypeOf('function');
    expect(handlers.handleReplayPlayPause).toBeTypeOf('function');
    expect(handlers.handleReplaySpeedChange).toBeTypeOf('function');
    expect(handlers.handleReplayCameraToggle).toBeTypeOf('function');
    expect(handlers.handleReplayMapToggle).toBeTypeOf('function');
    expect(handlers.handleReplayMapZoomIn).toBeTypeOf('function');
    expect(handlers.handleReplayMapZoomOut).toBeTypeOf('function');
    expect(handlers.getIsReplayMode).toBeTypeOf('function');
    expect(handlers.setIsReplayMode).toBeTypeOf('function');
    expect(handlers.reset).toBeTypeOf('function');
  });

  // Why: Default state must match the original module-level initialization.
  it('should initialize with default state', () => {
    expect(handlers.getIsReplayMode()).toBe(false);
  });
});

// ============================================================================
// startReplayForEntry
// ============================================================================

describe('startReplayForEntry', () => {
  let handlers: ReplayHandlers;

  beforeEach(() => {
    vi.clearAllMocks();
    handlers = createReplayHandlers();

    const app = document.createElement('div');
    app.id = 'app';
    document.body.appendChild(app);
    const modal = document.createElement('div');
    modal.id = 'setup-modal';
    document.body.appendChild(modal);
  });

  afterEach(() => {
    document.getElementById('app')?.remove();
    document.getElementById('setup-modal')?.remove();
    // Leave a clean mock slate: these tests start a replay (calling shared UI
    // mocks like updatePlayPauseButton), and the next describe's "no-op" test
    // asserts those mocks were not called.
    vi.clearAllMocks();
  });

  // Why: the handler must read the zip file and hand its bytes to
  // startReplayMode, with the page's container.
  it('starts a replay of exactly the given entry', async () => {
    const session = createMockSessionEntry('picked.zip');

    const started = await handlers.startReplayForEntry(session);

    expect(started).toBe(true);
    expect(session.fileHandle.getFile).toHaveBeenCalledTimes(1);
    expect(mockStartReplayMode).toHaveBeenCalledWith(
      expect.any(Uint8Array),
      expect.objectContaining({
        container: document.getElementById('app'),
        ignoreLoopClosures: false,
      })
    );
  });

  // Why: "Without drift correction" must be forwarded to startReplayMode so
  // loop-closure actions are dropped at replay start.
  it('forwards ignoreLoopClosures', async () => {
    await handlers.startReplayForEntry(createMockSessionEntry('test.zip'), {
      ignoreLoopClosures: true,
    });

    expect(mockStartReplayMode).toHaveBeenCalledWith(
      expect.any(Uint8Array),
      expect.objectContaining({ ignoreLoopClosures: true })
    );
  });

  // Why: the start screen must be hidden and the replay controls shown.
  it('hides the start screen and shows the replay controls', async () => {
    await handlers.startReplayForEntry(createMockSessionEntry('test.zip'));

    expect(hideSetupModal).toHaveBeenCalledTimes(1);
    expect(showSetupModal).not.toHaveBeenCalled();
    expect(showReplayControls).toHaveBeenCalled();
    expect(updatePlayPauseButton).toHaveBeenCalledWith('playing');
  });

  // Why: playback must start at the requested speed factor, 1 unless given.
  it.each([
    [undefined, 1],
    [{ speedFactor: 4 }, 4],
  ])('plays with the options %o at speed %d', async (options, speed) => {
    await handlers.startReplayForEntry(
      createMockSessionEntry('test.zip'),
      options
    );

    expect(mockReplayController.play).toHaveBeenCalledWith(speed);
  });

  // Why: a broken zip must be said, and the start screen must come back, or
  // a black page without a way on is left.
  it('says a failure and gives the start screen back', async () => {
    mockStartReplayMode.mockRejectedValueOnce(new Error('corrupt zip'));

    const started = await handlers.startReplayForEntry(
      createMockSessionEntry('test.zip')
    );

    expect(started).toBe(false);
    expect(showError).toHaveBeenCalledWith(
      'This recording could not be replayed. The log says why.'
    );
    expect(showSetupModal).toHaveBeenCalledTimes(1);
    expect(showReplayControls).not.toHaveBeenCalled();
  });
});

// ============================================================================
// handleReplayPlayPause
// ============================================================================

/** Why these tests matter: the end page lies over this replay. A start that
 *  fails must leave that page alone, and the way back must leave nothing of
 *  the replay on it. */
describe('startReplayOfZip', () => {
  const zip = new Blob([new Uint8Array([7, 8, 9])]);

  beforeEach(() => {
    vi.clearAllMocks();
    document.body.innerHTML = '<div id="app"></div>';
    mockStartReplayMode.mockResolvedValue(mockReplayController);
  });
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('replays the bytes of that zip without touching the start screen', async () => {
    const handlers = createReplayHandlers();
    await expect(handlers.startReplayOfZip(zip)).resolves.toBe(true);
    const [bytes] = mockStartReplayMode.mock.calls[0] as [Uint8Array];
    expect([...bytes]).toEqual([7, 8, 9]);
    expect(showReplayControls).toHaveBeenCalledOnce();
    expect(mockReplayController.play).toHaveBeenCalledWith(1);
    expect(hideSetupModal).not.toHaveBeenCalled();
  });

  it('says no for one that cannot be opened, and shows no other screen', async () => {
    mockStartReplayMode.mockRejectedValueOnce(new Error('not a zip'));
    const handlers = createReplayHandlers();
    await expect(handlers.startReplayOfZip(zip)).resolves.toBe(false);
    expect(showReplayControls).not.toHaveBeenCalled();
    expect(showSetupModal).not.toHaveBeenCalled();
  });

  it('takes everything down on leaving, and can start again', async () => {
    const handlers = createReplayHandlers();
    await handlers.startReplayOfZip(zip);
    handlers.leave();
    expect(mockReplayController.dispose).toHaveBeenCalledOnce();
    expect(hideReplayControls).toHaveBeenCalledOnce();
    await expect(handlers.startReplayOfZip(zip)).resolves.toBe(true);
    expect(mockStartReplayMode).toHaveBeenCalledTimes(2);
  });
});

describe('handleReplayPlayPause', () => {
  // Why: When no controller exists, play/pause should be a no-op.
  it('should be a no-op when no replay controller exists', () => {
    const handlers = createReplayHandlers();
    // Should not throw
    handlers.handleReplayPlayPause();
    expect(updatePlayPauseButton).not.toHaveBeenCalled();
  });

  // Why: While playing, the handler must pause and update the button state.
  it('should pause when currently playing', async () => {
    const handlers = createReplayHandlers();

    // Start a replay to get a controller
    const session = createMockSessionEntry('test.zip');

    // Set up DOM
    const app = document.createElement('div');
    app.id = 'app';
    document.body.appendChild(app);
    const modal = document.createElement('div');
    modal.id = 'setup-modal';
    document.body.appendChild(modal);

    await handlers.startReplayForEntry(session);
    vi.clearAllMocks();

    // Simulate playing state
    vi.mocked(mockReplayController.getState).mockReturnValue('playing');

    handlers.handleReplayPlayPause();

    expect(mockReplayController.pause).toHaveBeenCalled();
    expect(updatePlayPauseButton).toHaveBeenCalledWith('paused');
    expect(updateStatus).toHaveBeenCalledWith('Replay paused');

    app.remove();
    modal.remove();
  });

  // Why: While paused, the handler must resume and update the button state.
  it('should resume when currently paused', async () => {
    const handlers = createReplayHandlers();

    const session = createMockSessionEntry('test.zip');

    const app = document.createElement('div');
    app.id = 'app';
    document.body.appendChild(app);
    const modal = document.createElement('div');
    modal.id = 'setup-modal';
    document.body.appendChild(modal);

    await handlers.startReplayForEntry(session);
    vi.clearAllMocks();

    vi.mocked(mockReplayController.getState).mockReturnValue('paused');

    handlers.handleReplayPlayPause();

    expect(mockReplayController.resume).toHaveBeenCalled();
    expect(updatePlayPauseButton).toHaveBeenCalledWith('playing');
    expect(updateStatus).toHaveBeenCalledWith('Replaying...');

    app.remove();
    modal.remove();
  });
});

// ============================================================================
// handleReplaySpeedChange
// ============================================================================

describe('handleReplaySpeedChange', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // Why: Speed changes must delegate to the replay controller.
  it('should set speed on the replay controller', async () => {
    const handlers = createReplayHandlers();

    const session = createMockSessionEntry('test.zip');

    const app = document.createElement('div');
    app.id = 'app';
    document.body.appendChild(app);
    const modal = document.createElement('div');
    modal.id = 'setup-modal';
    document.body.appendChild(modal);

    await handlers.startReplayForEntry(session);

    handlers.handleReplaySpeedChange(4);

    expect(mockReplayController.setSpeed).toHaveBeenCalledWith(4);

    app.remove();
    modal.remove();
  });

  // Why: Without a controller, speed change should be a safe no-op.
  it('should be a no-op when no replay controller exists', () => {
    const handlers = createReplayHandlers();
    // Should not throw, and should not call any UI functions
    handlers.handleReplaySpeedChange(2);
    expect(mockReplayController.setSpeed).not.toHaveBeenCalled();
  });
});

// ============================================================================
// handleReplayCameraToggle
// ============================================================================

describe('handleReplayCameraToggle', () => {
  // Why: Camera toggle must delegate to the replay scene and update the UI button.
  it('should toggle camera mode and update button', () => {
    const handlers = createReplayHandlers();

    vi.mocked(getCameraMode).mockReturnValue('fps');

    handlers.handleReplayCameraToggle();

    expect(toggleCameraMode).toHaveBeenCalled();
    expect(updateCameraModeButton).toHaveBeenCalledWith('fps');
  });
});

// ============================================================================
// handleReplayMapToggle
// ============================================================================

describe('handleReplayMapToggle', () => {
  let handlers: ReplayHandlers;

  beforeEach(() => {
    vi.clearAllMocks();
    MockMapOverlayConstructor._constructorSpy.mockClear();
    handlers = createReplayHandlers();
  });

  // Why: Without an active replay controller, map toggle should be a no-op
  // (no scene/camera available to create the overlay).
  it('should not create MapOverlay when no replay controller exists', () => {
    handlers.handleReplayMapToggle();

    expect(MockMapOverlayConstructor._constructorSpy).not.toHaveBeenCalled();
    expect(mockMapOverlay.toggle).not.toHaveBeenCalled();
  });

  // Why: Even with a controller, if the replay scene is not initialized
  // (getReplayState returns null), the handler should warn and abort.
  it('should not create MapOverlay when replay scene state is null', async () => {
    // Start a replay to get a controller
    const session = createMockSessionEntry('test.zip');

    // Create the DOM elements a replay needs
    const app = document.createElement('div');
    app.id = 'app';
    document.body.appendChild(app);
    const modal = document.createElement('div');
    modal.id = 'setup-modal';
    document.body.appendChild(modal);

    await handlers.startReplayForEntry(session);

    vi.mocked(getReplayState).mockReturnValue(null);

    handlers.handleReplayMapToggle();

    expect(MockMapOverlayConstructor._constructorSpy).not.toHaveBeenCalled();

    app.remove();
    modal.remove();
  });

  // Why: On first toggle, the handler must lazily create a MapOverlay
  // with the replay scene + camera + cameraFollower, then toggle.
  it('should lazily create MapOverlay on first toggle', async () => {
    const session = createMockSessionEntry('test.zip');

    const app = document.createElement('div');
    app.id = 'app';
    document.body.appendChild(app);
    const modal = document.createElement('div');
    modal.id = 'setup-modal';
    document.body.appendChild(modal);

    await handlers.startReplayForEntry(session);

    const mockScene = {} as unknown as ReplaySceneState['scene'];
    const mockCamera = {} as unknown as ReplaySceneState['camera'];
    const mockFollower = {} as unknown as Object3D;
    vi.mocked(getReplayState).mockReturnValue({
      scene: mockScene,
      camera: mockCamera,
    } as unknown as ReplaySceneState);
    vi.mocked(getCameraFollower).mockReturnValue(mockFollower);

    handlers.handleReplayMapToggle();

    expect(
      MockMapOverlayConstructor._constructorSpy
    ).toHaveBeenCalledExactlyOnceWith(
      mockScene,
      mockCamera,
      expect.objectContaining({ mapParent: mockFollower })
    );
    expect(mockMapOverlay.toggle).toHaveBeenCalledOnce();

    app.remove();
    modal.remove();
  });

  // Why: On second toggle, the handler should reuse the existing MapOverlay
  // and not create a new one.
  it('should reuse existing MapOverlay on subsequent toggles', async () => {
    const session = createMockSessionEntry('test.zip');

    const app = document.createElement('div');
    app.id = 'app';
    document.body.appendChild(app);
    const modal = document.createElement('div');
    modal.id = 'setup-modal';
    document.body.appendChild(modal);

    await handlers.startReplayForEntry(session);

    vi.mocked(getReplayState).mockReturnValue({
      scene: {},
      camera: {},
    } as unknown as ReplaySceneState);
    vi.mocked(getCameraFollower).mockReturnValue({} as unknown as Object3D);

    // First and second toggle
    handlers.handleReplayMapToggle();
    handlers.handleReplayMapToggle();

    expect(MockMapOverlayConstructor._constructorSpy).toHaveBeenCalledOnce();
    expect(mockMapOverlay.toggle).toHaveBeenCalledTimes(2);

    app.remove();
    modal.remove();
  });

  // Why: When the store has GPS data, the handler should set the initial
  // GPS position on the MapOverlay before the first toggle.
  it('should set GPS position from store state on first creation', async () => {
    const session = createMockSessionEntry('test.zip');

    const app = document.createElement('div');
    app.id = 'app';
    document.body.appendChild(app);
    const modal = document.createElement('div');
    modal.id = 'setup-modal';
    document.body.appendChild(modal);

    await handlers.startReplayForEntry(session);

    // Set up store to return GPS data
    vi.mocked(mockReplayStore.getState).mockReturnValue({
      gpsData: {
        gpsEvents: {
          gpsPositions: [
            { latitude: 50.0, longitude: 8.0, coordinates: [0, 0, 0] },
          ],
        },
      },
    } as unknown as CombinedRootState);

    vi.mocked(getReplayState).mockReturnValue({
      scene: {},
      camera: {},
    } as unknown as ReplaySceneState);
    vi.mocked(getCameraFollower).mockReturnValue({} as unknown as Object3D);

    handlers.handleReplayMapToggle();

    expect(mockMapOverlay.setGpsPosition).toHaveBeenCalledWith(50.0, 8.0);
    expect(mockMapOverlay.toggle).toHaveBeenCalledOnce();

    app.remove();
    modal.remove();
  });

  // Why: The handler must call setMapOverlay on the controller so the
  // store subscriber can update the map with future GPS events.
  it('should register overlay with replay controller', async () => {
    const session = createMockSessionEntry('test.zip');

    const app = document.createElement('div');
    app.id = 'app';
    document.body.appendChild(app);
    const modal = document.createElement('div');
    modal.id = 'setup-modal';
    document.body.appendChild(modal);

    await handlers.startReplayForEntry(session);

    vi.mocked(getReplayState).mockReturnValue({
      scene: {},
      camera: {},
    } as unknown as ReplaySceneState);
    vi.mocked(getCameraFollower).mockReturnValue({} as unknown as Object3D);

    handlers.handleReplayMapToggle();

    expect(mockReplayController.setMapOverlay).toHaveBeenCalledWith(
      expect.objectContaining({
        toggle: expect.any(Function),
        setGpsPosition: expect.any(Function),
      })
    );

    app.remove();
    modal.remove();
  });
});

// ============================================================================
// State management
// ============================================================================

describe('replay handler state management', () => {
  // Why: isReplayMode must be settable and gettable (used by main.ts init
  // and handleOpenFolder).
  it('should get/set isReplayMode', () => {
    const handlers = createReplayHandlers();

    expect(handlers.getIsReplayMode()).toBe(false);

    handlers.setIsReplayMode(true);
    expect(handlers.getIsReplayMode()).toBe(true);
  });

  // Why: reset() must clear all replay state for test isolation or app reset.
  it('should reset all state', () => {
    const handlers = createReplayHandlers();

    handlers.setIsReplayMode(true);

    handlers.reset();

    expect(handlers.getIsReplayMode()).toBe(false);
  });

  // Why (Issue #1): reset() must dispose the replayController (Three.js scene,
  // store subscriptions, ReplayEngine abort controller) and the mapOverlay
  // (Leaflet DOM nodes, tile layers). Without dispose, repeated replays leak
  // GPU memory and can cause WebGL context loss on mobile.
  it('should dispose replayController on reset (Issue #1)', async () => {
    const handlers = createReplayHandlers();

    // Start a replay to set replayController
    document.body.innerHTML =
      '<div id="app"></div><div id="setup-modal"></div>';
    const session = createMockSessionEntry('session.zip');
    handlers.setIsReplayMode(true);

    await handlers.startReplayForEntry(session);

    expect(mockReplayController.dispose).not.toHaveBeenCalled();

    handlers.reset();

    expect(mockReplayController.dispose).toHaveBeenCalledTimes(1);
  });

  // Why (Issue #1): mapOverlay holds Leaflet map DOM nodes and tile connections.
  // Without dispose on reset, these resources leak on each replay cycle.
  it('should dispose mapOverlay on reset (Issue #1)', async () => {
    const handlers = createReplayHandlers();

    // Start a replay to set replayController
    document.body.innerHTML =
      '<div id="app"></div><div id="setup-modal"></div>';
    const session = createMockSessionEntry('session.zip');

    await handlers.startReplayForEntry(session);

    // Trigger map creation by toggling with scene state
    const mockScene = {} as unknown as Object3D;
    const mockCamera = {} as unknown as Object3D;
    vi.mocked(getReplayState).mockReturnValue({
      scene: mockScene,
      camera: mockCamera,
    } as ReplaySceneState);
    vi.mocked(mockReplayController.getStore().getState).mockReturnValue({
      gpsData: { gpsEvents: { gpsPositions: [] } },
    } as unknown as CombinedRootState);
    handlers.handleReplayMapToggle();

    // Now reset — mapOverlay.dispose() should be called
    handlers.reset();

    expect(mockMapOverlay.dispose).toHaveBeenCalledTimes(1);
  });
});

// ============================================================================
// Replay map zoom handlers
// ============================================================================

describe('handleReplayMapZoomIn / handleReplayMapZoomOut', () => {
  // Why: Zoom buttons are safe no-ops when the overlay hasn't been created yet.
  it('should not throw when map overlay has not been created', () => {
    const handlers = createReplayHandlers();
    expect(() => handlers.handleReplayMapZoomIn()).not.toThrow();
    expect(() => handlers.handleReplayMapZoomOut()).not.toThrow();
  });
});
