/**
 * replay-ui.ts — DOM manipulation module for the replay mode UI.
 *
 * Wires the playback controls and updates the progress and status displays.
 * Which recording is played is chosen on the start screen's page of older
 * recordings (start-page-older.ts).
 *
 * This is a pure presentation layer — no business logic. All actions
 * are delegated to callbacks provided via initReplayUI().
 */

// ─── Types ────────────────────────────────────────────────────

/** Callbacks wired by main.ts to connect UI events to replay orchestration. */
export interface ReplayUICallbacks {
  onPlayPause: () => void;
  onSpeedChange: (speedFactor: number) => void;
  onCameraToggle: () => void;
  onMapToggle: () => void;
  onMapZoomIn: () => void;
  onMapZoomOut: () => void;
}

// ─── Module state ─────────────────────────────────────────────

let callbacks: ReplayUICallbacks | null = null;

// ─── Helpers ──────────────────────────────────────────────────

function el(id: string): HTMLElement | null {
  return document.getElementById(id);
}

function hide(id: string): void {
  el(id)?.classList.add('hidden');
}

function show(id: string): void {
  el(id)?.classList.remove('hidden');
}

// ─── Init ─────────────────────────────────────────────────────

/**
 * Wire event listeners on replay UI elements.
 * Must be called once after DOM is ready.
 */
export function initReplayUI(cb: ReplayUICallbacks): void {
  callbacks = cb;

  // Play/Pause button
  el('btn-replay-play-pause')?.addEventListener('click', () => {
    callbacks?.onPlayPause();
  });

  // Camera toggle button
  el('btn-camera-toggle')?.addEventListener('click', () => {
    callbacks?.onCameraToggle();
  });

  // Map toggle button (replay mode)
  el('btn-map-toggle-replay')?.addEventListener('click', () => {
    callbacks?.onMapToggle();
  });

  // Map zoom buttons (replay mode)
  el('btn-map-zoom-in-replay')?.addEventListener('click', () => {
    callbacks?.onMapZoomIn();
  });
  el('btn-map-zoom-out-replay')?.addEventListener('click', () => {
    callbacks?.onMapZoomOut();
  });

  // Live speed presets (in the playback controls overlay)
  for (const btn of document.querySelectorAll('.replay-live-speed')) {
    btn.addEventListener('click', () => {
      const speed = parseFloat((btn as HTMLElement).dataset.replaySpeed ?? '1');
      callbacks?.onSpeedChange(speed);
    });
  }
}

// ─── Playback controls ───────────────────────────────────────

/** Show replay playback controls, color legend, and hide recording controls. */
export function showReplayControls(): void {
  show('replay-controls');
  show('replay-legend');
  hide('controls');
}

/** Hide replay playback controls and color legend; the recording controls get
 *  their place back. */
export function hideReplayControls(): void {
  hide('replay-controls');
  hide('replay-legend');
  show('controls');
}

/** Update progress display. */
export function updateReplayProgress(current: number, total: number): void {
  const progress = el('replay-progress');
  if (progress) {
    progress.textContent = `Action ${current}/${total}`;
  }
}

/** Update play/pause button appearance based on replay state. */
export function updatePlayPauseButton(
  state: 'playing' | 'paused' | 'completed'
): void {
  const btn = el('btn-replay-play-pause');
  if (!btn) {
    return;
  }

  switch (state) {
    case 'playing':
      btn.textContent = '⏸ Pause';
      break;
    case 'paused':
      btn.textContent = '▶ Resume';
      break;
    case 'completed':
      btn.textContent = '✅ Complete';
      break;
  }
}

/** Update camera mode button label. */
export function updateCameraModeButton(mode: 'orbit' | 'fps'): void {
  const btn = el('btn-camera-toggle');
  if (!btn) {
    return;
  }

  btn.textContent = mode === 'orbit' ? '🔄 Orbit' : '🎮 Free Fly';
}
