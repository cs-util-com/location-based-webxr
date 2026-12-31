/**
 * HUD / UI Module
 *
 * Manages the HTML overlay elements: status display, buttons, modals.
 */

import { getRequiredElement } from '../utils/dom-helpers';

// The HUD shared mutable state (host callbacks, permission/storage flags,
// cached required elements) and the UICallbacks contract live in
// hud-state.ts so extracted panels can share them without importing this
// module back (simplify-loop Area 5 stage C).
import {
  hudState,
  STOP_BUTTON_IDLE_LABEL,
  type UICallbacks,
} from './hud-state';

export type { UICallbacks } from './hud-state';

function nameStopButton(btnStop: HTMLElement, word?: string): void {
  hudState.stopLabel = word ?? STOP_BUTTON_IDLE_LABEL;
  if (word === undefined) return;
  btnStop.textContent = word;
  btnStop.setAttribute('aria-label', word);
}

/**
 * Initialize UI event listeners. `stopWord` replaces what the Stop button
 * says, to the eye and to a screen reader, while a recording runs.
 */
export function initUI(cbs: UICallbacks, stopWord?: string): void {
  hudState.callbacks = cbs;

  // Recording controls - core functionality
  const btnStart = getRequiredElement('btn-start');
  const btnStop = getRequiredElement('btn-stop');
  nameStopButton(btnStop, stopWord);
  const btnRefPoint = getRequiredElement('btn-ref-point');

  // Secondary ref point button — always in DOM, shown only for Part B proximity feature
  const btnNewRefPoint = getRequiredElement('btn-new-ref-point');

  // Recording indicator element
  const recordingIndicator = getRequiredElement('recording-indicator');

  // Cache required elements for use in other functions
  hudState.cachedElements = {
    btnStart,
    btnStop,
    btnRefPoint,
    btnNewRefPoint,
    recordingIndicator,
  };

  // Optional elements - graceful degradation allowed
  const btnMap = document.getElementById('btn-map');

  btnStart.addEventListener('click', () => {
    void hudState.callbacks?.onStartRecording();
  });

  btnStop.addEventListener('click', () => {
    void hudState.callbacks?.onStopRecording();
  });

  btnRefPoint.addEventListener('click', () => {
    void hudState.callbacks?.onMarkRefPoint();
  });

  btnNewRefPoint.addEventListener('click', () => {
    void hudState.callbacks?.onMarkNewRefPoint();
  });

  // Optional map button
  btnMap?.addEventListener('click', () => {
    hudState.callbacks?.onToggleMap();
  });

  // Optional map zoom buttons
  const btnZoomIn = document.getElementById('btn-map-zoom-in');
  const btnZoomOut = document.getElementById('btn-map-zoom-out');
  btnZoomIn?.addEventListener('click', () => {
    hudState.callbacks?.onMapZoomIn();
  });
  btnZoomOut?.addEventListener('click', () => {
    hudState.callbacks?.onMapZoomOut();
  });
}

/**
 * Update the status text in the HUD
 */
export function updateStatus(text: string): void {
  const statusText = document.getElementById('status-text');
  if (statusText) {
    statusText.textContent = text;
    statusText.className = 'text-green-400';
  }
}

/**
 * Show an error message
 */
export function showError(message: string): void {
  const statusText = document.getElementById('status-text');
  if (statusText) {
    statusText.textContent = message;
    statusText.className = 'text-red-400';
  }
}

/**
 * Update GPS accuracy display
 */
export function updateGpsInfo(accuracy: number): void {
  const gpsInfo = document.getElementById('gps-info');
  const gpsAccuracy = document.getElementById('gps-accuracy');
  if (gpsInfo && gpsAccuracy) {
    gpsInfo.classList.remove('hidden');
    gpsAccuracy.textContent = `±${accuracy.toFixed(1)}m`;
    gpsAccuracy.className =
      accuracy < 10
        ? 'text-green-400'
        : accuracy < 30
          ? 'text-yellow-400'
          : 'text-red-400';
  }
}

/**
 * Update AR tracking status display
 */
export function updateArInfo(tracking: string): void {
  const arInfo = document.getElementById('ar-info');
  const arTracking = document.getElementById('ar-tracking');
  if (arInfo && arTracking) {
    arInfo.classList.remove('hidden');
    arTracking.textContent = tracking;
  }
}

/**
 * Update the live frame capture counter in the HUD.
 * Shown during recording so the user can immediately see if image capture is working.
 *
 * @param count - Number of frames captured so far
 */
export function updateFrameCount(count: number): void {
  const frameCountInfo = document.getElementById('frame-count-info');
  const frameCountSpan = document.getElementById('frame-count');
  if (frameCountInfo && frameCountSpan) {
    frameCountInfo.classList.remove('hidden');
    frameCountSpan.textContent = String(count);
    // Color: red if stuck at 0 after a while, green otherwise
    frameCountSpan.className = count > 0 ? 'text-green-400' : 'text-yellow-400';
  }
}

/**
 * Hide the frame count display (e.g., when recording stops).
 */
export function hideFrameCount(): void {
  const frameCountInfo = document.getElementById('frame-count-info');
  if (frameCountInfo) {
    frameCountInfo.classList.add('hidden');
  }
}

// ---------------------------------------------------------------------------
// Tracking Quality indicator — lives in hud-tracking-quality-panel.ts
// (simplify-loop Area 5). Re-exported here so every HUD consumer (and the
// wiring tests' `vi.mock('./ui/hud')` factories) keeps this single seam.
// ---------------------------------------------------------------------------

export {
  updateTrackingQuality,
  hideTrackingQuality,
} from './hud-tracking-quality-panel';

// ---------------------------------------------------------------------------
// Sync + AbsCompass status rows — live in hud-status-rows.ts (simplify-loop
// Area 5, stage B). Re-exported here so every HUD consumer keeps this seam.
// ---------------------------------------------------------------------------

// (The AbsCompassStatusDisplay type is exported by hud-status-rows.ts itself;
// no consumer imports it by name — callers are structurally typed — so it is
// deliberately not re-exported here, which knip would flag as unused.)
export {
  updateSyncStatus,
  setAbsCompassStatus,
  hideAbsCompass,
  hideQrStatus,
} from './hud-status-rows';

/** Take the start screen away: AR is open, or a replay runs. */
export function hideSetupModal(): void {
  document.getElementById('setup-modal')?.classList.add('hidden');
}

/** Show the start screen again. What it shows is in the store. */
export function showSetupModal(): void {
  document.getElementById('setup-modal')?.classList.remove('hidden');
}

/**
 * Back to the start screen for the next recording: the controls of the last
 * one are hidden. What the start screen asks again is the store's
 * (`nextRecordingPrepared`).
 */
export function resetUIForNewRecording(): void {
  showSetupModal();
  if (hudState.cachedElements) {
    hudState.cachedElements.btnStart.classList.add('hidden');
    hudState.cachedElements.btnStop.classList.add('hidden');
    hudState.cachedElements.btnRefPoint.classList.add('hidden');
    hudState.cachedElements.recordingIndicator.classList.add('hidden');
  }
}

/**
 * Show AR ready controls (after AR session starts, before recording begins).
 *
 * Per the Application State Machine (README.md#application-state-machine):
 * In AR_READY state, the Start button is visible (not the Stop button) so the
 * user can explicitly choose when to begin recording.
 */

const DEFAULT_REF_POINT_LABEL = '📍 Mark Point';

export function showArReadyControls(): void {
  if (!hudState.cachedElements) {
    throw new Error('showArReadyControls called before initUI()');
  }
  // Show Start button (user must explicitly start recording)
  hudState.cachedElements.btnStart.classList.remove('hidden');
  // Hide Stop button (not recording yet)
  hudState.cachedElements.btnStop.classList.add('hidden');
  // Hide ref point button (only available during recording)
  hudState.cachedElements.btnRefPoint.classList.add('hidden');
  // Hide secondary "add new ref point" button
  hudState.cachedElements.btnNewRefPoint.classList.add('hidden');
  // Hide recording indicator (not recording yet)
  hudState.cachedElements.recordingIndicator.classList.add('hidden');
  // Reset ref point button label for next session (Change D)
  hudState.cachedElements.btnRefPoint.textContent = DEFAULT_REF_POINT_LABEL;
  // Clear any leftover proximity hint (D3) so it does not linger into the
  // next AR_READY state before recording starts.
  updateRefPointHint(undefined);
}

/**
 * Update the ref point button label to reflect proximity to a known ref point.
 * Called on each GPS update during recording. Pass `undefined` to reset to default.
 */
export function updateRefPointButtonLabel(refPointName?: string): void {
  if (!hudState.cachedElements) {
    return;
  }
  hudState.cachedElements.btnRefPoint.textContent = refPointName
    ? `📍 Capture '${refPointName}'`
    : DEFAULT_REF_POINT_LABEL;
}

/**
 * Update the inline ref-point proximity hint so the button's name relabel
 * reads as a *location confirmation* rather than a mysterious "the marker
 * name switched to an older one".
 *
 * - Not near a known point (`undefined`) → hint hidden; the "📍 Mark Point"
 *   button is self-explanatory and a persistent hint would just be clutter.
 * - Same cell as a known point (`isNeighborCell === false`) → "You're at
 *   '<name>' — tap 📍 to re-observe it." (the ➕ button is hidden here).
 * - Neighbour cell (`isNeighborCell === true`) → "Near '<name>' — tap 📍 to
 *   re-observe it, or ➕ to mark a new point here." (both options are live).
 *
 * Display-only: this changes no marking behaviour and adds no name-management
 * UI (names stay secondary to the H3 cell). Looks the element up lazily and is
 * a no-op when absent (trimmed test fixtures / pre-`initUI`).
 */
export function updateRefPointHint(nearby?: {
  displayName: string;
  isNeighborCell: boolean;
}): void {
  const hint = document.getElementById('ref-point-hint');
  if (!hint) {
    return;
  }
  if (!nearby) {
    hint.textContent = '';
    hint.classList.add('hidden');
    return;
  }
  hint.textContent = nearby.isNeighborCell
    ? `Near '${nearby.displayName}' — tap 📍 to re-observe it, or ➕ to mark a new point here.`
    : `You're at '${nearby.displayName}' — tap 📍 to re-observe it.`;
  hint.classList.remove('hidden');
}

/**
 * Show or hide the secondary "+" button for creating a new ref point
 * when the user is in a neighboring H3 cell of an existing ref point.
 */
export function setNewRefPointButtonVisible(visible: boolean): void {
  if (!hudState.cachedElements) {
    return;
  }
  hudState.cachedElements.btnNewRefPoint.classList.toggle('hidden', !visible);
}

/**
 * Show recording controls (after recording starts).
 *
 * Per the Application State Machine (README.md#application-state-machine):
 * In RECORDING state, the Stop button is visible and Start is hidden.
 */
export function showRecordingControls(): void {
  if (!hudState.cachedElements) {
    throw new Error('showRecordingControls called before initUI()');
  }
  hudState.cachedElements.btnStart.classList.add('hidden');
  hudState.cachedElements.btnStop.classList.remove('hidden');
  hudState.cachedElements.btnRefPoint.classList.remove('hidden');

  // A prior stop may have left the button in its busy state — ensure each new
  // recording starts with a clean, enabled "Stop" button.
  setStopButtonBusy(false);

  // Show recording indicator
  hudState.cachedElements.recordingIndicator.classList.remove('hidden');
}

/** The in-progress label of the recording Stop button. */
const STOP_BUTTON_BUSY_LABEL = '⏹ Stopping…';

/**
 * Move the Stop button into (or out of) its in-progress state.
 *
 * Stopping a recording runs a final external sync that can take many seconds
 * for large sessions. Per the async-feedback rule (CLAUDE.md) the button must
 * become clearly non-idle for that duration: disabled (so it cannot be tapped
 * again — the double-tap that produced Sentry issue 7319627943), relabelled to
 * "Stopping…", and flagged `aria-busy` for assistive tech. Passing `false`
 * restores the idle label and re-enables the button.
 */
export function setStopButtonBusy(busy: boolean, busyLabel?: string): void {
  if (!hudState.cachedElements) {
    throw new Error('setStopButtonBusy called before initUI()');
  }
  const btnStop = hudState.cachedElements.btnStop;
  btnStop.toggleAttribute('disabled', busy);
  btnStop.setAttribute('aria-busy', busy ? 'true' : 'false');
  btnStop.textContent = busy
    ? (busyLabel ?? STOP_BUTTON_BUSY_LABEL)
    : hudState.stopLabel;
}

/**
 * Hide recording controls and return to AR_READY state (after recording stops).
 *
 * This is semantically equivalent to showArReadyControls() but named for the
 * transition context (stopping recording) rather than the destination state.
 * Keeping both allows callers to express intent clearly.
 */
export function hideRecordingControls(): void {
  showArReadyControls();
}
