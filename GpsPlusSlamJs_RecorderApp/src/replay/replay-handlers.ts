/**
 * Replay Handlers
 *
 * Encapsulates all replay-mode state and event handlers, extracted from
 * main.ts (Finding #7 — main.ts decomposition, replay controller extraction).
 *
 * A replay runs on its own store (the controller's); the app's live store
 * and the views that follow it are not touched. The dependencies (UI, file
 * system, replay-mode orchestrator) are imported directly, the same
 * modules they were imported from in main.ts.
 */

import { startReplayMode, type ReplayModeController } from './replay-mode.js';
import type { SessionEntry } from '../storage/recording-discovery.js';
import {
  hideReplayControls,
  updateReplayProgress,
  showReplayControls,
  updatePlayPauseButton,
  updateCameraModeButton,
} from '../ui/replay-ui.js';
import {
  hideSetupModal,
  showError,
  showSetupModal,
  updateStatus,
} from '../ui/hud.js';
import { showToast, TOAST_DURATION_ERROR } from '../ui/toast.js';
import {
  toggleCameraMode,
  getCameraMode,
  getCameraFollower,
  getReplayState,
} from 'gps-plus-slam-app-framework/ar/replay-scene';
import { LeafletMapOverlay } from 'gps-plus-slam-app-framework/visualization/leaflet-map-overlay';
import { createLogger } from 'gps-plus-slam-app-framework/utils/logger';

const log = createLogger('ReplayHandlers');

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface ReplayStartOptions {
  /** 1 unless given; the playback controls change it later. */
  readonly speedFactor?: number;
  /** Leave out the recorded drift corrections on revisits. */
  readonly ignoreLoopClosures?: boolean;
}

export interface ReplayHandlers {
  // Event handlers
  /** Replay a recording; resolves with false when it could not start (the
   *  start screen is back then). Never rejects. */
  startReplayForEntry(
    entry: SessionEntry,
    options?: ReplayStartOptions
  ): Promise<boolean>;
  /** Replay the finished zip of the recording that is on the end page;
   *  resolves with false when it could not start. Touches no other screen.
   *  Never rejects. */
  startReplayOfZip(zip: Blob): Promise<boolean>;
  handleReplayPlayPause(): void;
  handleReplaySpeedChange(speed: number): void;
  handleReplayCameraToggle(): void;
  handleReplayMapToggle(): void;
  handleReplayMapZoomIn(): void;
  handleReplayMapZoomOut(): void;

  // State accessors
  getIsReplayMode(): boolean;
  setIsReplayMode(value: boolean): void;

  // Lifecycle
  reset(): void;
  /** End the replay and take its controls off the page. */
  leave(): void;
}

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

export function createReplayHandlers(): ReplayHandlers {
  // --- State ---
  let isReplayMode = false;
  let replayController: ReplayModeController | null = null;
  let mapOverlay: LeafletMapOverlay | null = null;

  // --- Handlers ---

  /** Builds the scene of a recording and plays it; rejects when it cannot. */
  async function run(
    read: () => Promise<Blob>,
    status: string,
    { speedFactor = 1, ignoreLoopClosures = false }: ReplayStartOptions = {},
    beforeScene: () => void = () => {}
  ): Promise<void> {
    updateStatus('Loading session...');
    const zipData = new Uint8Array(await (await read()).arrayBuffer());

    // Get the app container for the Three.js canvas
    const container = document.getElementById('app')!;

    beforeScene();

    // Initialize replay via orchestrator (R6, R7, R8)
    replayController = await startReplayMode(zipData, {
      container,
      ignoreLoopClosures,
      onProgress: (current: number, total: number) => {
        updateReplayProgress(current, total);
      },
      onComplete: () => {
        updatePlayPauseButton('completed');
        updateStatus('Replay complete');
        showToast('✅ Replay complete', { severity: 'info' });
        log.info('Replay complete');
      },
      onError: (actionIndex: number, error: Error) => {
        showToast(`Action ${actionIndex} failed: ${error.message}`, {
          severity: 'error',
          duration: TOAST_DURATION_ERROR,
        });
      },
    });

    // Show playback controls and start replay. An earlier replay of this page
    // may have left the camera button on another word.
    showReplayControls();
    updatePlayPauseButton('playing');
    updateCameraModeButton(getCameraMode());
    updateReplayProgress(0, replayController.getActionCount());
    updateStatus(status);

    // Start playback (don't await: UI controls need to be responsive)
    void replayController.play(speedFactor);
  }

  async function startReplayForEntry(
    session: SessionEntry,
    options: ReplayStartOptions = {}
  ): Promise<boolean> {
    log.info(`Starting replay of "${session.filename}"...`);
    try {
      await run(
        () => session.fileHandle.getFile(),
        `Replaying: ${session.filename}`,
        options,
        hideSetupModal
      );
      return true;
    } catch (err) {
      log.error('Failed to start replay:', err);
      showError('This recording could not be replayed. The log says why.');
      // Else a black page without a way on is left.
      showSetupModal();
      return false;
    }
  }

  async function startReplayOfZip(zip: Blob): Promise<boolean> {
    log.info(`Starting replay of the finished zip (${zip.size} bytes)...`);
    try {
      await run(() => Promise.resolve(zip), 'Replaying this recording');
      return true;
    } catch (err) {
      log.error('Failed to start the replay of the finished zip:', err);
      return false;
    }
  }

  function handleReplayPlayPause(): void {
    if (!replayController) {
      return;
    }

    const state = replayController.getState();
    if (state === 'playing') {
      replayController.pause();
      updatePlayPauseButton('paused');
      updateStatus('Replay paused');
    } else if (state === 'paused') {
      void replayController.resume();
      updatePlayPauseButton('playing');
      updateStatus('Replaying...');
    }
  }

  function handleReplaySpeedChange(speed: number): void {
    replayController?.setSpeed(speed);
    log.info(`Replay speed changed to ${speed}x`);
  }

  function handleReplayCameraToggle(): void {
    toggleCameraMode();
    updateCameraModeButton(getCameraMode());
  }

  function handleReplayMapToggle(): void {
    if (!replayController) {
      return;
    }

    // Lazily create the map overlay on first toggle
    if (!mapOverlay) {
      const sceneState = getReplayState();
      if (!sceneState) {
        log.warn('Cannot create map overlay — replay scene not initialized');
        return;
      }

      const follower = getCameraFollower();
      mapOverlay = new LeafletMapOverlay(sceneState.scene, sceneState.camera, {
        mapParent: follower ?? undefined,
      });

      // Set initial GPS position from store state
      const state = replayController.getStore().getState();
      const lastGpsPoint =
        state.gpsData?.gpsEvents?.gpsPositions?.at(-1) ?? null;
      if (lastGpsPoint) {
        mapOverlay.setGpsPosition(
          lastGpsPoint.latitude,
          lastGpsPoint.longitude
        );
      }

      // Register with controller so store subscribers can update the map
      replayController.setMapOverlay(mapOverlay);
      log.info('Map overlay created lazily for replay mode');
    }

    mapOverlay.toggle();
    log.info(
      `Replay map overlay ${mapOverlay.isVisible() ? 'shown' : 'hidden'}`
    );
  }

  function handleReplayMapZoomIn(): void {
    mapOverlay?.zoomIn();
  }

  function handleReplayMapZoomOut(): void {
    mapOverlay?.zoomOut();
  }

  // --- State accessors ---

  function getIsReplayMode(): boolean {
    return isReplayMode;
  }

  function setIsReplayMode(value: boolean): void {
    isReplayMode = value;
  }

  function reset(): void {
    isReplayMode = false;
    if (replayController) {
      replayController.dispose();
      replayController = null;
    }
    if (mapOverlay) {
      mapOverlay.dispose();
      mapOverlay = null;
    }
  }

  function leave(): void {
    reset();
    hideReplayControls();
  }

  return {
    startReplayForEntry,
    startReplayOfZip,
    handleReplayPlayPause,
    handleReplaySpeedChange,
    handleReplayCameraToggle,
    handleReplayMapToggle,
    handleReplayMapZoomIn,
    handleReplayMapZoomOut,
    getIsReplayMode,
    setIsReplayMode,
    reset,
    leave,
  };
}
