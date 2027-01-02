// @vitest-environment jsdom
/**
 * Tests for replay-ui.ts: DOM manipulation module for the replay mode UI.
 *
 * Why these tests matter:
 * The replay UI module bridges HTML elements from index.html and the replay-mode
 * orchestrator. These tests verify that element visibility toggling, progress
 * updates, and event wiring work correctly while a replay plays.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  initReplayUI,
  updateReplayProgress,
  showReplayControls,
  hideReplayControls,
  updatePlayPauseButton,
  updateCameraModeButton,
  type ReplayUICallbacks,
} from './replay-ui';

/**
 * Minimal HTML fixture matching the replay-related element IDs from index.html.
 * Includes the recording controls (to test hiding) and the replay elements.
 */
function createReplayHtmlFixture(): string {
  return `
    <!-- Recording controls -->
    <div id="controls">
      <button id="btn-start">Start Recording</button>
      <button id="btn-stop" class="hidden">Stop</button>
    </div>

    <!-- Replay controls overlay -->
    <div id="replay-controls" class="hidden">
      <button id="btn-replay-play-pause">▶ Play</button>
      <span id="replay-progress">Action 0/0</span>
      <button data-replay-speed="0.1" class="replay-live-speed">0.1×</button>
      <button data-replay-speed="0.2" class="replay-live-speed">0.2×</button>
      <button data-replay-speed="0.5" class="replay-live-speed">0.5×</button>
      <button data-replay-speed="1" class="replay-live-speed">1×</button>
      <button data-replay-speed="2" class="replay-live-speed">2×</button>
      <button data-replay-speed="5" class="replay-live-speed">5×</button>
      <button data-replay-speed="10" class="replay-live-speed">10×</button>
      <button id="btn-camera-toggle">🔄 Orbit</button>
      <button id="btn-map-toggle-replay">🗺️</button>
    </div>

    <!-- Color legend for replay 3D view -->
    <div id="replay-legend" class="hidden">
      <span data-legend-entry class="flex items-center gap-1"><span class="w-3 h-3 rounded-full bg-yellow-400 inline-block"></span> GPS</span>
      <span data-legend-entry class="flex items-center gap-1"><span class="w-3 h-3 rounded-full bg-cyan-400 inline-block"></span> Fused VIO</span>
      <span data-legend-entry class="flex items-center gap-1"><span class="w-3 h-3 rounded-full bg-red-500 inline-block"></span> Alignment Snapshot</span>
    </div>
  `;
}

function createCallbacks(): ReplayUICallbacks {
  return {
    onPlayPause: vi.fn(),
    onSpeedChange: vi.fn(),
    onCameraToggle: vi.fn(),
    onMapToggle: vi.fn(),
    onMapZoomIn: vi.fn(),
    onMapZoomOut: vi.fn(),
  };
}

describe('replay-ui', () => {
  let callbacks: ReplayUICallbacks;

  beforeEach(() => {
    document.body.innerHTML = createReplayHtmlFixture();
    callbacks = createCallbacks();
  });

  describe('initReplayUI - event wiring', () => {
    beforeEach(() => {
      initReplayUI(callbacks);
    });

    it('fires onPlayPause when play/pause button clicked', () => {
      const btn = document.getElementById('btn-replay-play-pause')!;
      btn.click();

      expect(callbacks.onPlayPause).toHaveBeenCalled();
    });

    it('fires onSpeedChange when live speed button clicked', () => {
      const btn = document.querySelector(
        '[data-replay-speed="5"]'
      ) as HTMLElement;
      btn.click();

      expect(callbacks.onSpeedChange).toHaveBeenCalledWith(5);
    });

    // Why: Slow-motion presets must fire onSpeedChange with sub-1× values.
    it('fires onSpeedChange with slow-motion value 0.1', () => {
      const btn = document.querySelector(
        '[data-replay-speed="0.1"]'
      ) as HTMLElement;
      btn.click();

      expect(callbacks.onSpeedChange).toHaveBeenCalledWith(0.1);
    });

    // Why: Verify all 7 speed presets are present in the live overlay.
    it('has all 7 speed presets (0.1, 0.2, 0.5, 1, 2, 5, 10)', () => {
      const buttons = document.querySelectorAll('.replay-live-speed');
      const speeds = Array.from(buttons).map(
        (btn) => (btn as HTMLElement).dataset.replaySpeed
      );
      expect(speeds).toEqual(['0.1', '0.2', '0.5', '1', '2', '5', '10']);
    });

    it('fires onCameraToggle when camera button clicked', () => {
      const btn = document.getElementById('btn-camera-toggle')!;
      btn.click();

      expect(callbacks.onCameraToggle).toHaveBeenCalled();
    });

    // Why: The map toggle button in the replay controls overlay must fire
    // the onMapToggle callback to lazily create and toggle the map overlay.
    it('fires onMapToggle when replay map button clicked', () => {
      initReplayUI(callbacks);
      const btn = document.getElementById('btn-map-toggle-replay')!;
      btn.click();

      expect(callbacks.onMapToggle).toHaveBeenCalled();
    });
  });

  describe('updateReplayProgress', () => {
    it('updates progress text with current/total format', () => {
      updateReplayProgress(45, 111);

      const progress = document.getElementById('replay-progress')!;
      expect(progress.textContent).toBe('Action 45/111');
    });
  });

  describe('showReplayControls / hideReplayControls', () => {
    it('shows replay controls and hides recording controls', () => {
      showReplayControls();

      expect(
        document.getElementById('replay-controls')!.classList.contains('hidden')
      ).toBe(false);
      expect(
        document.getElementById('controls')!.classList.contains('hidden')
      ).toBe(true);
    });

    // Why: the page goes on after a replay of the recording just made. The
    // next recording would have no Start button else.
    it('gives the recording controls their place back', () => {
      showReplayControls();
      hideReplayControls();
      expect(document.getElementById('controls')!.className).toBe('');
    });

    it('hides replay controls', () => {
      showReplayControls(); // Show first
      hideReplayControls();

      expect(
        document.getElementById('replay-controls')!.classList.contains('hidden')
      ).toBe(true);
    });

    // Why: The color legend must appear alongside the replay controls
    // so users know what each sphere color means in the 3D view.
    it('shows the replay legend when showing replay controls', () => {
      showReplayControls();

      const legend = document.getElementById('replay-legend')!;
      expect(legend).not.toBeNull();
      expect(legend.classList.contains('hidden')).toBe(false);
    });

    // Why: The legend must be hidden when replay controls are hidden
    // to keep the UI clean outside of replay playback.
    it('hides the replay legend when hiding replay controls', () => {
      showReplayControls();
      hideReplayControls();

      const legend = document.getElementById('replay-legend')!;
      expect(legend.classList.contains('hidden')).toBe(true);
    });
  });

  // Why: The color legend provides an on-screen
  // reference for the 3 sphere types rendered in the 3D replay view.
  describe('replay color legend', () => {
    it('contains exactly 3 legend entries', () => {
      const legend = document.getElementById('replay-legend')!;
      expect(legend).not.toBeNull();

      const entries = legend.querySelectorAll('[data-legend-entry]');
      expect(entries.length).toBe(3);
    });

    it('has GPS entry with yellow dot', () => {
      const legend = document.getElementById('replay-legend')!;
      const entries = legend.querySelectorAll('[data-legend-entry]');
      const gpsEntry = entries[0] as HTMLElement;

      expect(gpsEntry.textContent).toContain('GPS');
      const dot = gpsEntry.querySelector('.rounded-full') as HTMLElement;
      expect(dot).not.toBeNull();
      expect(dot.classList.contains('bg-yellow-400')).toBe(true);
    });

    it('has Fused VIO entry with cyan dot', () => {
      const legend = document.getElementById('replay-legend')!;
      const entries = legend.querySelectorAll('[data-legend-entry]');
      const fusedEntry = entries[1] as HTMLElement;

      expect(fusedEntry.textContent).toContain('Fused VIO');
      const dot = fusedEntry.querySelector('.rounded-full') as HTMLElement;
      expect(dot).not.toBeNull();
      expect(dot.classList.contains('bg-cyan-400')).toBe(true);
    });

    it('has Alignment Snapshot entry with red dot', () => {
      const legend = document.getElementById('replay-legend')!;
      const entries = legend.querySelectorAll('[data-legend-entry]');
      const snapEntry = entries[2] as HTMLElement;

      expect(snapEntry.textContent).toContain('Alignment Snapshot');
      const dot = snapEntry.querySelector('.rounded-full') as HTMLElement;
      expect(dot).not.toBeNull();
      expect(dot.classList.contains('bg-red-500')).toBe(true);
    });
  });

  describe('updatePlayPauseButton', () => {
    it('shows pause icon when playing', () => {
      updatePlayPauseButton('playing');
      const btn = document.getElementById('btn-replay-play-pause')!;
      expect(btn.textContent).toContain('⏸');
      expect(btn.textContent).toContain('Pause');
    });

    it('shows play icon when paused', () => {
      updatePlayPauseButton('paused');
      const btn = document.getElementById('btn-replay-play-pause')!;
      expect(btn.textContent).toContain('▶');
      expect(btn.textContent).toContain('Resume');
    });

    it('shows replay icon when completed', () => {
      updatePlayPauseButton('completed');
      const btn = document.getElementById('btn-replay-play-pause')!;
      expect(btn.textContent).toContain('Complete');
    });
  });

  describe('updateCameraModeButton', () => {
    it('shows orbit label when in orbit mode', () => {
      updateCameraModeButton('orbit');
      const btn = document.getElementById('btn-camera-toggle')!;
      expect(btn.textContent).toContain('Orbit');
    });

    it('shows FPS label when in fps mode', () => {
      updateCameraModeButton('fps');
      const btn = document.getElementById('btn-camera-toggle')!;
      expect(btn.textContent).toContain('Free Fly');
    });
  });

  // ---------------------------------------------------------------------------
  // Replay zoom button wiring
  // ---------------------------------------------------------------------------

  describe('replay zoom buttons', () => {
    /**
     * Why this test matters:
     * Zoom buttons enable zoom control for the 3D map in replay mode, where
     * native Leaflet pinch-to-zoom is blocked by pointer-events: none on
     * the CSS3DRenderer wrapper.
     */
    it('fires onMapZoomIn when replay zoom-in button clicked', () => {
      // Add zoom buttons to the fixture
      const replayControls = document.getElementById('replay-controls')!;
      const zoomIn = document.createElement('button');
      zoomIn.id = 'btn-map-zoom-in-replay';
      replayControls.appendChild(zoomIn);

      initReplayUI(callbacks);
      zoomIn.click();

      expect(callbacks.onMapZoomIn).toHaveBeenCalledOnce();
    });

    it('fires onMapZoomOut when replay zoom-out button clicked', () => {
      const replayControls = document.getElementById('replay-controls')!;
      const zoomOut = document.createElement('button');
      zoomOut.id = 'btn-map-zoom-out-replay';
      replayControls.appendChild(zoomOut);

      initReplayUI(callbacks);
      zoomOut.click();

      expect(callbacks.onMapZoomOut).toHaveBeenCalledOnce();
    });

    /**
     * Why this test matters:
     * Zoom buttons are optional — replay must work without them in the DOM.
     */
    it('does not throw when zoom buttons are missing', () => {
      expect(() => initReplayUI(callbacks)).not.toThrow();
    });
  });
});
