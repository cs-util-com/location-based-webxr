# replay-ui.ts

## Purpose

The controls that lie over a running replay: play and pause, speed, camera, map, progress and the colour legend. Pure DOM: every tap goes to a callback. Choosing a recording is a page of the start screen (`start-page-older.ts`).

## Public API

- `initReplayUI(callbacks)`: wires the elements. Missing ones are skipped.
- `showReplayControls()`: shows the controls and the legend, hides the recording controls.
- `hideReplayControls()`: hides the controls and the legend, and gives the recording controls their place back: the next recording needs them.
- `updateReplayProgress(current, total)`: "Action N/M".
- `updatePlayPauseButton(state)`: playing, paused or completed.
- `updateCameraModeButton(mode)`: orbit or fps.
- `ReplayUICallbacks`: `onPlayPause`, `onSpeedChange(speed)`, `onCameraToggle`, `onMapToggle`, `onMapZoomIn`, `onMapZoomOut`.

## Elements

- `replay-controls`, `replay-legend`, `controls`, `btn-replay-play-pause`, `replay-progress`, `btn-camera-toggle`, `btn-map-toggle-replay`, `btn-map-zoom-in-replay`, `btn-map-zoom-out-replay`.
- `.replay-live-speed[data-replay-speed]`: 0.1, 0.2, 0.5, 1, 2, 5 and 10.

## Invariants & assumptions

- A replay starts at 1x. The speed is set while it runs.

## Example

```ts
initReplayUI({
  onPlayPause,
  onSpeedChange,
  onCameraToggle,
  onMapToggle,
  onMapZoomIn,
  onMapZoomOut,
});
showReplayControls();
```

## Tests

- `replay-ui.test.ts`: wiring, progress, button states, speeds, map buttons and the legend.
