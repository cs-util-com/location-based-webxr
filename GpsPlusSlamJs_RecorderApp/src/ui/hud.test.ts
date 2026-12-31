/**
 * Unit tests for HUD / UI module.
 *
 * Tests the fail-fast behavior for required DOM elements
 * and proper initialization order enforcement.
 *
 * @vitest-environment jsdom
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  initUI,
  updateStatus,
  showError,
  updateGpsInfo,
  updateArInfo,
  updateFrameCount,
  hideFrameCount,
  hideRecordingControls,
  showRecordingControls,
  setStopButtonBusy,
  updateRefPointButtonLabel,
  setNewRefPointButtonVisible,
  updateRefPointHint,
  type UICallbacks,
} from './hud.js';
import {
  extractElementById,
  loadFullIndexHtml,
} from '../test-utils/html-fixtures.js';

/**
 * Creates a minimal DOM structure for testing.
 * Returns cleanup function to reset the DOM.
 */
function setupMinimalDOM(): void {
  document.body.innerHTML = `
    <button id="btn-start"></button>
    <button id="btn-stop" class="hidden"></button>
    <button id="btn-ref-point" class="hidden"></button>
    <button id="btn-new-ref-point" class="hidden"></button>
    <button id="btn-map"></button>
    <div id="setup-modal"></div>
    <span id="status-text"></span>
    <div id="gps-info" class="hidden"><span id="gps-accuracy"></span></div>
    <div id="ar-info" class="hidden"><span id="ar-tracking"></span></div>
    <div id="frame-count-info" class="hidden"><span id="frame-count">0</span></div>
    <div id="recording-indicator" class="hidden"></div>
  `;
}

/**
 * Creates a mock UICallbacks object for testing.
 */
function createMockCallbacks(): UICallbacks {
  return {
    onStartRecording: vi.fn(),
    onStopRecording: vi.fn(),
    onMarkRefPoint: vi.fn(),
    onMarkNewRefPoint: vi.fn(),
    onToggleMap: vi.fn(),
    onMapZoomIn: vi.fn(),
    onMapZoomOut: vi.fn(),
  };
}

describe('initUI', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  /**
   * Why this test matters:
   * Verifies fail-fast for recording control buttons.
   */
  it('throws when recording controls are missing', () => {
    document.body.innerHTML = `
      <div id="recording-indicator"></div>
    `;

    expect(() => initUI(createMockCallbacks())).toThrow(
      "Required UI element '#btn-start' not found"
    );
  });

  /**
   * Why this test matters:
   * Confirms that when all required elements exist, initialization succeeds.
   */
  it('succeeds when all required elements are present', () => {
    setupMinimalDOM();

    expect(() => initUI(createMockCallbacks())).not.toThrow();
  });

  /**
   * Why this test matters:
   * The map button is optional - app should work without it.
   */
  it('succeeds when optional btn-map is missing', () => {
    document.body.innerHTML = `
      <button id="btn-start"></button>
      <button id="btn-stop"></button>
      <button id="btn-ref-point"></button>
      <button id="btn-new-ref-point"></button>
      <div id="recording-indicator"></div>
    `;

    expect(() => initUI(createMockCallbacks())).not.toThrow();
  });

  /**
   * Why this test matters:
   * The external backup buttons are optional - app works with OPFS alone.
   */
  it('succeeds when external backup buttons are missing', () => {
    document.body.innerHTML = `
      <button id="btn-start"></button>
      <button id="btn-stop"></button>
      <button id="btn-ref-point"></button>
      <button id="btn-new-ref-point"></button>
      <div id="recording-indicator"></div>
    `;

    expect(() => initUI(createMockCallbacks())).not.toThrow();
  });

  /**
   * Why this test matters:
   * Verifies fail-fast for recording-indicator element.
   * This element is cached and used during recording start/stop,
   * so missing it should fail early rather than at runtime.
   */
  it('throws when recording-indicator is missing', () => {
    document.body.innerHTML = `
      <button id="btn-start"></button>
      <button id="btn-stop"></button>
      <button id="btn-ref-point"></button>
      <button id="btn-new-ref-point"></button>
    `;

    expect(() => initUI(createMockCallbacks())).toThrow(
      "Required UI element '#recording-indicator' not found"
    );
  });
});

describe('updateStatus', () => {
  /**
   * Why this test matters:
   * Verifies status updates work with graceful degradation.
   */
  it('updates status text when element exists', () => {
    setupMinimalDOM();
    initUI(createMockCallbacks());

    updateStatus('Recording...');

    const statusText = document.getElementById('status-text');
    expect(statusText?.textContent).toBe('Recording...');
  });

  /**
   * Why this test matters:
   * Verifies graceful degradation - no crash when element is missing.
   */
  it('does not throw when status-text is missing', () => {
    document.body.innerHTML = `
      <button id="btn-start"></button>
      <button id="btn-stop"></button>
      <button id="btn-ref-point"></button>
      <button id="btn-new-ref-point"></button>
      <div id="recording-indicator"></div>
    `;
    initUI(createMockCallbacks());

    expect(() => updateStatus('Test')).not.toThrow();
  });
});

describe('updateGpsInfo', () => {
  beforeEach(() => {
    setupMinimalDOM();
    initUI(createMockCallbacks());
  });

  // Why this test matters: the readout starts hidden, so a value written into
  // it without revealing it never reaches the user.
  it('reveals the GPS readout', () => {
    updateGpsInfo(5.5);

    expect(
      document.getElementById('gps-info')?.classList.contains('hidden')
    ).toBe(false);
  });

  /**
   * Why this test matters:
   * Verifies GPS accuracy is displayed with correct formatting.
   */
  it('shows GPS accuracy with correct formatting', () => {
    updateGpsInfo(5.5);

    const gpsAccuracy = document.getElementById('gps-accuracy');
    expect(gpsAccuracy?.textContent).toBe('±5.5m');
  });

  /**
   * Why this test matters:
   * Verifies color coding for good accuracy (green < 10m).
   */
  it('uses green color for good accuracy', () => {
    updateGpsInfo(5);

    const gpsAccuracy = document.getElementById('gps-accuracy');
    expect(gpsAccuracy?.className).toBe('text-green-400');
  });

  /**
   * Why this test matters:
   * Verifies color coding for moderate accuracy (yellow 10-30m).
   */
  it('uses yellow color for moderate accuracy', () => {
    updateGpsInfo(15);

    const gpsAccuracy = document.getElementById('gps-accuracy');
    expect(gpsAccuracy?.className).toBe('text-yellow-400');
  });

  /**
   * Why this test matters:
   * Verifies color coding for poor accuracy (red > 30m).
   */
  it('uses red color for poor accuracy', () => {
    updateGpsInfo(50);

    const gpsAccuracy = document.getElementById('gps-accuracy');
    expect(gpsAccuracy?.className).toBe('text-red-400');
  });
});

describe('updateArInfo', () => {
  /**
   * Why this test matters:
   * Verifies AR tracking status is displayed correctly.
   */
  it('shows AR tracking status', () => {
    setupMinimalDOM();
    initUI(createMockCallbacks());

    updateArInfo('Tracking');

    const arTracking = document.getElementById('ar-tracking');
    expect(arTracking?.textContent).toBe('Tracking');
    // It starts hidden, so the text alone would never reach the user.
    expect(
      document.getElementById('ar-info')?.classList.contains('hidden')
    ).toBe(false);
  });
});

describe('updateFrameCount', () => {
  /**
   * Why this test matters:
   * The live frame counter shows immediately during recording that image
   * capture is working. If this display breaks, video frame capture issues
   * become invisible.
   */
  it('shows frame count and unhides the container', () => {
    setupMinimalDOM();

    updateFrameCount(42);

    const info = document.getElementById('frame-count-info');
    const count = document.getElementById('frame-count');
    expect(info?.classList.contains('hidden')).toBe(false);
    expect(count?.textContent).toBe('42');
  });

  it('shows yellow color when count is 0', () => {
    setupMinimalDOM();

    updateFrameCount(0);

    const count = document.getElementById('frame-count');
    expect(count?.className).toBe('text-yellow-400');
  });

  it('shows green color when count is positive', () => {
    setupMinimalDOM();

    updateFrameCount(1);

    const count = document.getElementById('frame-count');
    expect(count?.className).toBe('text-green-400');
  });
});

describe('hideFrameCount', () => {
  /**
   * Why this test matters:
   * Frame counter should be hidden when recording stops to avoid
   * showing stale data on the summary or setup screens.
   */
  it('hides the frame count container', () => {
    setupMinimalDOM();
    // First show it
    updateFrameCount(10);
    expect(
      document.getElementById('frame-count-info')?.classList.contains('hidden')
    ).toBe(false);

    hideFrameCount();

    expect(
      document.getElementById('frame-count-info')?.classList.contains('hidden')
    ).toBe(true);
  });
});

describe('showError', () => {
  /**
   * Why this test matters:
   * Verifies error messages are displayed with red styling.
   */
  it('shows error with red styling', () => {
    setupMinimalDOM();
    initUI(createMockCallbacks());

    showError('Connection failed');

    const statusText = document.getElementById('status-text');
    expect(statusText?.textContent).toBe('Connection failed');
    expect(statusText?.className).toBe('text-red-400');
  });
});

describe('hideRecordingControls', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  /**
   * Why this test matters:
   * Verifies the recording indicator is hidden when recording stops.
   * This tests the cached element is correctly used.
   */
  it('hides the recording indicator', () => {
    setupMinimalDOM();
    initUI(createMockCallbacks());

    const indicator = document.getElementById('recording-indicator')!;
    // Simulate it being visible (as if recording was active)
    indicator.classList.remove('hidden');

    hideRecordingControls();

    expect(indicator.classList.contains('hidden')).toBe(true);
  });

  /**
   * Why this test matters:
   * Verifies btn-start is shown and btn-stop/btn-ref-point are hidden.
   */
  it('shows start button and hides stop/ref-point buttons', () => {
    setupMinimalDOM();
    initUI(createMockCallbacks());

    const btnStart = document.getElementById('btn-start')!;
    const btnStop = document.getElementById('btn-stop')!;
    const btnRefPoint = document.getElementById('btn-ref-point')!;

    // Simulate recording state
    btnStart.classList.add('hidden');
    btnStop.classList.remove('hidden');
    btnRefPoint.classList.remove('hidden');

    hideRecordingControls();

    expect(btnStart.classList.contains('hidden')).toBe(false);
    expect(btnStop.classList.contains('hidden')).toBe(true);
    expect(btnRefPoint.classList.contains('hidden')).toBe(true);
  });

  /**
   * Why this test matters:
   * Ensures proper initialization order is enforced.
   * Calling hideRecordingControls before initUI is a programming error.
   */
  it('throws when called before initUI', async () => {
    vi.resetModules();
    setupMinimalDOM();

    // Import fresh module without cached state
    const { hideRecordingControls: freshHideRecordingControls } =
      await import('./hud.js');

    expect(() => freshHideRecordingControls()).toThrow('called before initUI');
  });
});

/**
 * Tests for setStopButtonBusy.
 *
 * UI feedback for async actions (CLAUDE.md): stopping a recording runs a
 * multi-second final sync. The Stop button must move to a distinguishable
 * in-progress state (disabled + relabelled + aria-busy) while that work runs,
 * and return to its idle state for the next recording. This is the feedback
 * that removes the double-tap which caused Sentry issue 7319627943.
 */
describe('showRecordingControls', () => {
  // Why this test matters: this swap is what tells the operator a recording is
  // running, and Stop is the only way to end it.
  it('swaps Start for Stop and the ref point button, and shows the indicator', () => {
    setupMinimalDOM();
    initUI(createMockCallbacks());
    const hidden = (id: string): boolean | undefined =>
      document.getElementById(id)?.classList.contains('hidden');

    showRecordingControls();

    expect(hidden('btn-start')).toBe(true);
    expect(hidden('btn-stop')).toBe(false);
    expect(hidden('btn-ref-point')).toBe(false);
    expect(hidden('recording-indicator')).toBe(false);
  });
});

describe('setStopButtonBusy', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('disables, relabels and marks the Stop button busy', () => {
    setupMinimalDOM();
    initUI(createMockCallbacks());

    const btnStop = document.getElementById('btn-stop') as HTMLButtonElement;
    btnStop.textContent = '⏹ Stop';

    setStopButtonBusy(true);

    expect(btnStop.hasAttribute('disabled')).toBe(true);
    expect(btnStop.getAttribute('aria-busy')).toBe('true');
    // Label must visibly change so the user sees the action was registered.
    expect(btnStop.textContent).not.toBe('⏹ Stop');
    expect(btnStop.textContent?.toLowerCase()).toContain('stopping');
  });

  // Why this test matters: a scan for a splat ends with "Done". The word must
  // hold after each reset of the button, not only until the first one, and a
  // screen reader must hear it too.
  it('says the word given to initUI while a recording runs', () => {
    setupMinimalDOM();
    initUI(createMockCallbacks(), 'Done');
    const btnStop = document.getElementById('btn-stop') as HTMLButtonElement;

    showRecordingControls();
    expect(btnStop.textContent).toBe('Done');
    expect(btnStop.getAttribute('aria-label')).toBe('Done');
    setStopButtonBusy(true);
    setStopButtonBusy(false);
    expect(btnStop.textContent).toBe('Done');
  });

  it('restores the idle Stop button state', () => {
    setupMinimalDOM();
    initUI(createMockCallbacks());

    const btnStop = document.getElementById('btn-stop') as HTMLButtonElement;

    setStopButtonBusy(true);
    setStopButtonBusy(false);

    expect(btnStop.hasAttribute('disabled')).toBe(false);
    expect(btnStop.getAttribute('aria-busy')).toBe('false');
    expect(btnStop.textContent).toBe('⏹ Stop');
  });

  /**
   * Why this test matters: a new recording must start with a clean (enabled,
   * "Stop") button even if the prior stop left it in the busy state.
   */
  it('is reset to idle by showRecordingControls', () => {
    setupMinimalDOM();
    initUI(createMockCallbacks());

    const btnStop = document.getElementById('btn-stop') as HTMLButtonElement;
    setStopButtonBusy(true);

    showRecordingControls();

    expect(btnStop.hasAttribute('disabled')).toBe(false);
    expect(btnStop.getAttribute('aria-busy')).toBe('false');
    expect(btnStop.textContent).toBe('⏹ Stop');
  });

  it('throws when called before initUI', async () => {
    vi.resetModules();
    setupMinimalDOM();

    const { setStopButtonBusy: freshSetStopButtonBusy } =
      await import('./hud.js');

    expect(() => freshSetStopButtonBusy(true)).toThrow('called before initUI');
  });
});

/**
 * Tests for showArReadyControls function.
 *
 * When entering AR (AR_READY state), show the Start button, NOT the Stop
 * button. The Stop button should only appear when recording is active.
 *
 * See: README.md#application-state-machine
 */
describe('showArReadyControls', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  /**
   * Why this test matters:
   * When entering AR_READY state, the Start Recording button should be visible
   * so the user can explicitly choose when to begin recording (avoiding a
   * contradictory UI state).
   */
  it('shows the start button in AR_READY state', async () => {
    vi.resetModules();
    setupMinimalDOM();

    const { initUI: freshInitUI, showArReadyControls } =
      await import('./hud.js');
    freshInitUI(createMockCallbacks());

    const btnStart = document.getElementById('btn-start')!;
    // Initially hidden (from initial DOM state)
    btnStart.classList.add('hidden');

    showArReadyControls();

    expect(btnStart.classList.contains('hidden')).toBe(false);
  });

  /**
   * Why this test matters:
   * The Stop button should NOT be shown when entering AR.
   * It should only appear after the user clicks Start Recording.
   */
  it('hides the stop button in AR_READY state', async () => {
    vi.resetModules();
    setupMinimalDOM();

    const { initUI: freshInitUI, showArReadyControls } =
      await import('./hud.js');
    freshInitUI(createMockCallbacks());

    const btnStop = document.getElementById('btn-stop')!;
    // Ensure it's visible before calling
    btnStop.classList.remove('hidden');

    showArReadyControls();

    expect(btnStop.classList.contains('hidden')).toBe(true);
  });

  /**
   * Why this test matters:
   * The recording indicator (pulsing red dot) should NOT be shown when entering AR.
   * It suggests active recording, which is misleading in AR_READY state.
   */
  it('hides the recording indicator in AR_READY state', async () => {
    vi.resetModules();
    setupMinimalDOM();

    const { initUI: freshInitUI, showArReadyControls } =
      await import('./hud.js');
    freshInitUI(createMockCallbacks());

    const indicator = document.getElementById('recording-indicator')!;
    // Ensure it's visible before calling
    indicator.classList.remove('hidden');

    showArReadyControls();

    expect(indicator.classList.contains('hidden')).toBe(true);
  });

  /**
   * Why this test matters:
   * The reference point button should NOT be shown in AR_READY state.
   * Marking ref points only makes sense during an active recording.
   */
  it('hides the reference point button in AR_READY state', async () => {
    vi.resetModules();
    setupMinimalDOM();

    const { initUI: freshInitUI, showArReadyControls } =
      await import('./hud.js');
    freshInitUI(createMockCallbacks());

    const btnRefPoint = document.getElementById('btn-ref-point')!;
    // Ensure it's visible before calling
    btnRefPoint.classList.remove('hidden');

    showArReadyControls();

    expect(btnRefPoint.classList.contains('hidden')).toBe(true);
  });

  /**
   * Why this test matters:
   * Ensures proper initialization order is enforced.
   */
  it('throws when called before initUI', async () => {
    vi.resetModules();
    setupMinimalDOM();

    const { showArReadyControls } = await import('./hud.js');

    expect(() => showArReadyControls()).toThrow('called before initUI');
  });
});

// ============================================================================
// showSetupModal Tests (soft reset for new recording)
// ============================================================================

describe('showSetupModal', () => {
  // Why this test matters: The soft reset must return the UI to the SETUP
  // screen by showing the setup modal that was hidden when entering AR.
  it('removes hidden class from setup-modal', async () => {
    vi.resetModules();
    setupMinimalDOM();
    const modal = document.getElementById('setup-modal')!;
    modal.classList.add('hidden');

    const { initUI: freshInitUI, showSetupModal } = await import('./hud.js');
    freshInitUI(createMockCallbacks());

    showSetupModal();

    expect(modal.classList.contains('hidden')).toBe(false);
  });

  // Why this test matters: When returning to setup, recording controls must
  // be hidden and the session summary panel must also be hidden.
  it('is safe to call when modal is already visible', async () => {
    vi.resetModules();
    setupMinimalDOM();
    const modal = document.getElementById('setup-modal')!;
    // Not hidden — already visible
    expect(modal.classList.contains('hidden')).toBe(false);

    const { initUI: freshInitUI, showSetupModal } = await import('./hud.js');
    freshInitUI(createMockCallbacks());

    // Should not throw
    showSetupModal();
    expect(modal.classList.contains('hidden')).toBe(false);
  });
});

// ============================================================================
// resetUIForNewRecording Tests (soft reset for new recording)
// ============================================================================

describe('resetUIForNewRecording', () => {
  // Why this test matters: The setup modal must be shown and recording controls
  // hidden so the user sees the configuration screen.
  it('shows setup modal and hides recording controls', async () => {
    vi.resetModules();
    setupMinimalDOM();
    const modal = document.getElementById('setup-modal')!;
    modal.classList.add('hidden');

    const { initUI: freshInitUI, resetUIForNewRecording } =
      await import('./hud.js');
    freshInitUI(createMockCallbacks());

    resetUIForNewRecording();

    expect(modal.classList.contains('hidden')).toBe(false);
    // Start/stop/ref buttons should be hidden
    expect(
      document.getElementById('btn-start')!.classList.contains('hidden')
    ).toBe(true);
    expect(
      document.getElementById('btn-stop')!.classList.contains('hidden')
    ).toBe(true);
    expect(
      document.getElementById('btn-ref-point')!.classList.contains('hidden')
    ).toBe(true);
  });
});

/**
 * Tests for updateRefPointButtonLabel.
 *
 * Why these tests matter:
 * During live recording, the ref point button label should change dynamically
 * to show the name of a nearby known ref point (H3 proximity detection).
 */
describe('updateRefPointButtonLabel', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  /**
   * Why this test matters:
   * When the user walks near a known ref point, the button should show
   * the ref point name so they can capture it with a single tap.
   */
  it('sets button text to capture label when given a ref point name', () => {
    setupMinimalDOM();
    initUI(createMockCallbacks());

    updateRefPointButtonLabel('Bank');

    const btn = document.getElementById('btn-ref-point')!;
    expect(btn.textContent).toBe("📍 Capture 'Bank'");
  });

  /**
   * Why this test matters:
   * When the user moves away from known ref points, the button should
   * revert to the default label for marking new points.
   */
  it('resets button text to default when called with undefined', () => {
    setupMinimalDOM();
    initUI(createMockCallbacks());

    // First set a name, then clear it
    updateRefPointButtonLabel('Bank');
    updateRefPointButtonLabel(undefined);

    const btn = document.getElementById('btn-ref-point')!;
    expect(btn.textContent).toBe('📍 Mark Point');
  });

  /**
   * Why this test matters:
   * Safety — calling before initUI should not throw (no cachedElements).
   */
  it('is a no-op when called before initUI', async () => {
    vi.resetModules();
    setupMinimalDOM();

    const { updateRefPointButtonLabel: freshFn } = await import('./hud.js');

    // Should not throw
    expect(() => freshFn('Bank')).not.toThrow();
  });
});

/**
 * Tests for ref point button label reset when recording stops.
 *
 * Why these tests matter:
 * When recording stops (showArReadyControls / hideRecordingControls),
 * the ref point button label must reset to the default "📍 Mark Point"
 * so the next recording session starts with a clean state.
 */
describe('showArReadyControls resets ref point button label', () => {
  /**
   * Why this test matters:
   * If the user was near a known ref point when recording stopped,
   * the next time the button is shown it should not carry over the
   * old proximity label.
   */
  it('resets ref point button label to default', async () => {
    vi.resetModules();
    setupMinimalDOM();

    const {
      initUI: freshInitUI,
      showArReadyControls,
      updateRefPointButtonLabel: freshUpdate,
    } = await import('./hud.js');
    freshInitUI(createMockCallbacks());

    // Simulate proximity label was set during recording
    freshUpdate('Bank');
    const btn = document.getElementById('btn-ref-point')!;
    expect(btn.textContent).toBe("📍 Capture 'Bank'");

    // Transition to AR_READY state (recording stopped)
    showArReadyControls();

    expect(btn.textContent).toBe('📍 Mark Point');
  });
});

// ---------------------------------------------------------------------------
// Map zoom button wiring
// ---------------------------------------------------------------------------

describe('hud zoom buttons', () => {
  beforeEach(() => {
    setupMinimalDOM();
  });

  /**
   * Why this test matters:
   * Zoom in/out buttons next to the map toggle allow users to control map
   * zoom level via the HUD, since native pinch-to-zoom is blocked by
   * pointer-events: none on the CSS3DRenderer wrapper.
   */
  it('should call onMapZoomIn when btn-map-zoom-in is clicked', () => {
    // Add zoom buttons to DOM
    const zoomIn = document.createElement('button');
    zoomIn.id = 'btn-map-zoom-in';
    document.body.appendChild(zoomIn);

    const cbs = createMockCallbacks();
    initUI(cbs);

    zoomIn.click();
    expect(cbs.onMapZoomIn).toHaveBeenCalledOnce();
  });

  it('should call onMapZoomOut when btn-map-zoom-out is clicked', () => {
    const zoomOut = document.createElement('button');
    zoomOut.id = 'btn-map-zoom-out';
    document.body.appendChild(zoomOut);

    const cbs = createMockCallbacks();
    initUI(cbs);

    zoomOut.click();
    expect(cbs.onMapZoomOut).toHaveBeenCalledOnce();
  });

  /**
   * Why this test matters:
   * Zoom buttons are optional — app must work without them in the DOM.
   */
  it('should not throw when zoom buttons are missing from DOM', () => {
    const cbs = createMockCallbacks();
    expect(() => initUI(cbs)).not.toThrow();
  });
});

// ============================================================================
// setNewRefPointButtonVisible (Part B — proximity + button, 2026-04-18)
// ============================================================================

/**
 * Tests for the secondary "+" button next to the ref point button.
 *
 * Why these tests matter:
 * When the user is in a neighboring H3 cell of an existing ref point
 * (inside gridDisk but different center cell), a small "+" button should
 * appear allowing them to create a new ref point at the current location.
 * This complements the primary button which re-observes the nearby point.
 */
describe('setNewRefPointButtonVisible', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  // Why: When the user is in a neighbor cell, the + button should become visible.
  it('shows btn-new-ref-point when called with true', () => {
    setupMinimalDOM();
    initUI(createMockCallbacks());

    setNewRefPointButtonVisible(true);

    const btn = document.getElementById('btn-new-ref-point')!;
    expect(btn.classList.contains('hidden')).toBe(false);
  });

  // Why: When the user leaves the neighbor cell zone, the + button hides.
  it('hides btn-new-ref-point when called with false', () => {
    setupMinimalDOM();
    initUI(createMockCallbacks());

    // First show it, then hide it
    setNewRefPointButtonVisible(true);
    setNewRefPointButtonVisible(false);

    const btn = document.getElementById('btn-new-ref-point')!;
    expect(btn.classList.contains('hidden')).toBe(true);
  });

  // Why: The + button must start hidden (default state in HTML).
  it('starts hidden by default', () => {
    setupMinimalDOM();
    initUI(createMockCallbacks());

    const btn = document.getElementById('btn-new-ref-point')!;
    expect(btn.classList.contains('hidden')).toBe(true);
  });

  // Why: Safety — calling before initUI should not throw.
  it('is a no-op when called before initUI', async () => {
    vi.resetModules();
    setupMinimalDOM();

    const { setNewRefPointButtonVisible: freshFn } = await import('./hud.js');

    expect(() => freshFn(true)).not.toThrow();
  });

  // Why: When recording stops (AR_READY state), the + button must be hidden
  // along with the primary ref point button.
  it('is hidden by showArReadyControls', async () => {
    vi.resetModules();
    setupMinimalDOM();

    const {
      initUI: freshInitUI,
      setNewRefPointButtonVisible: freshSetVisible,
      showArReadyControls,
    } = await import('./hud.js');
    freshInitUI(createMockCallbacks());

    // Make it visible first
    freshSetVisible(true);
    const btn = document.getElementById('btn-new-ref-point')!;
    expect(btn.classList.contains('hidden')).toBe(false);

    // Transition to AR_READY state
    showArReadyControls();
    expect(btn.classList.contains('hidden')).toBe(true);
  });

  // Why: Clicking the + button should call onMarkNewRefPoint to trigger
  // handleMarkRefPoint({ forceNew: true }) via main.ts wiring.
  it('calls onMarkNewRefPoint when btn-new-ref-point is clicked', () => {
    setupMinimalDOM();
    const cbs = createMockCallbacks();
    initUI(cbs);

    const btn = document.getElementById('btn-new-ref-point')!;
    btn.click();
    expect(cbs.onMarkNewRefPoint).toHaveBeenCalledOnce();
  });
});

/**
 * Tests for the in-AR ref-point proximity hint.
 *
 * Why these tests matter: the dual proximity model (tap to re-observe a nearby
 * known point vs. ➕ to force-create a new one, plus the button relabelling to
 * the nearby point's name) confused the field tester ("sometimes you create new
 * ones, sometimes the name switches to an older one"). The decision (D3) is to
 * KEEP the model but make the state legible: the displayed name is a *location
 * confirmation* ("you're at 'Bench', not its neighbour"). This hint renders that
 * confirmation inline. No name-management UI, no behaviour change.
 */
describe('updateRefPointHint', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('confirms the location and the re-observe action when in the same cell as a known point', () => {
    document.body.innerHTML = '<div id="ref-point-hint" class="hidden"></div>';

    updateRefPointHint({ displayName: 'Bench', isNeighborCell: false });

    const hint = document.getElementById('ref-point-hint')!;
    expect(hint.classList.contains('hidden')).toBe(false);
    expect(hint.textContent).toContain('Bench');
    expect(hint.textContent).toMatch(/re-observe/i);
    // Same cell: no ➕ guidance (the secondary button is hidden in this state).
    expect(hint.textContent).not.toContain('➕');
  });

  it('explains both the re-observe and the ➕ new-point option when in a neighbour cell', () => {
    document.body.innerHTML = '<div id="ref-point-hint" class="hidden"></div>';

    updateRefPointHint({ displayName: 'Bench', isNeighborCell: true });

    const hint = document.getElementById('ref-point-hint')!;
    expect(hint.classList.contains('hidden')).toBe(false);
    expect(hint.textContent).toContain('Bench');
    expect(hint.textContent).toMatch(/re-observe/i);
    // Neighbour cell: the ➕ force-new option is offered.
    expect(hint.textContent).toContain('➕');
  });

  it('hides the hint when not near any known point', () => {
    document.body.innerHTML =
      "<div id=\"ref-point-hint\">You're at 'Bench'</div>";

    updateRefPointHint(undefined);

    const hint = document.getElementById('ref-point-hint')!;
    expect(hint.classList.contains('hidden')).toBe(true);
    expect(hint.textContent).toBe('');
  });

  it('does not throw when the hint element is absent (defensive)', () => {
    expect(() =>
      updateRefPointHint({ displayName: 'X', isNeighborCell: false })
    ).not.toThrow();
  });

  it('index.html ships the hint element near the recording controls', () => {
    const full = loadFullIndexHtml();
    expect(full).toContain('id="ref-point-hint"');
  });
});
