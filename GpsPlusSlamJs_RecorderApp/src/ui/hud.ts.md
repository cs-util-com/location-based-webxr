# hud.ts

## Purpose

Manages the HTML overlay elements: status display, buttons, modals. Provides a callback-based interface for the main module.

Split per-panel: extracted panels ([`hud-tracking-quality-panel.ts`](hud-tracking-quality-panel.ts.md), [`hud-status-rows.ts`](hud-status-rows.ts.md)) are re-exported here so `./ui/hud` stays the single import seam; the shared mutable state (`UICallbacks`, cached elements) lives in [`hud-state.ts`](hud-state.ts.md).

## Public API

| Export                                                                          | Type                                       | Description                                                                                                                                                                                                                                                                                                                                                                                       |
| ------------------------------------------------------------------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `UICallbacks`                                                                   | interface                                  | Callback functions for UI events                                                                                                                                                                                                                                                                                                                                                                  |
| `initUI(callbacks, stopWord?)`                                                  | `(UICallbacks, string?) => void`           | Wire up event listeners. `stopWord` replaces "⏹ Stop" as the Stop button's idle label and its `aria-label`.                                                                                                                                                                                                                                                                                       |
| `updateStatus(text)`                                                            | `(string) => void`                         | Update status text (green)                                                                                                                                                                                                                                                                                                                                                                        |
| `showError(message)`                                                            | `(string) => void`                         | Show error (red)                                                                                                                                                                                                                                                                                                                                                                                  |
| `updateGpsInfo(accuracy)`                                                       | `(number) => void`                         | Update GPS accuracy display                                                                                                                                                                                                                                                                                                                                                                       |
| `updateArInfo(tracking)`                                                        | `(string) => void`                         | Update AR tracking status                                                                                                                                                                                                                                                                                                                                                                         |
| `showArReadyControls()`                                                         | `() => void`                               | Show Start button for AR_READY state                                                                                                                                                                                                                                                                                                                                                              |
| `showRecordingControls()`                                                       | `() => void`                               | Show Stop button for RECORDING state; resets the Stop button to its idle state (clears any leftover busy state from a prior stop)                                                                                                                                                                                                                                                                 |
| `hideRecordingControls()`                                                       | `() => void`                               | Hide recording UI controls                                                                                                                                                                                                                                                                                                                                                                        |
| `setStopButtonBusy(busy, busyLabel?)`                                           | `(boolean, string?) => void`               | Toggle the Stop button's in-progress state. `true` disables it, sets `aria-busy`, and relabels to `busyLabel` (default "⏹ Stopping…"; Stop passes each step's label) for the multi-second final sync (prevents double-taps during stop); `false` restores the idle label ("⏹ Stop", or the word given to `initUI`) and re-enables. Throws if called before `initUI()`.                            |
| `showSetupModal()` / `hideSetupModal()`                                         | `() => void`                               | Show or hide the start screen.                                                                                                                                                                                                                                                                                                                                                                    |
| `resetUIForNewRecording()`                                                      | `() => void`                               | Show the start screen and hide the recording controls.                                                                                                                                                                                                                                                                                                                                            |
| `updateFrameCount(count)`                                                       | `(number) => void`                         | Update the frame counter display during recording. Shows the `frame-count-info` container. Color is yellow when 0, green when > 0.                                                                                                                                                                                                                                                                |
| `hideFrameCount()`                                                              | `() => void`                               | Hide the frame counter display (called when recording stops).                                                                                                                                                                                                                                                                                                                                     |
| `updateRefPointButtonLabel(name?)`                                              | `(string?) => void`                        | Update ref point button text for proximity detection. Pass a name to show `"📍 Capture '<name>'"`, or undefined to reset to `"📍 Mark Point"`. No-op before `initUI()`.                                                                                                                                                                                                                           |
| `updateRefPointHint(nearby?)`                                                   | `({displayName, isNeighborCell}?) => void` | Inline proximity hint (`#ref-point-hint`) that makes the name relabel read as a **location confirmation**. `undefined` → hidden. Same cell → "You're at '\<name>' - tap 📍 to re-observe it." Neighbour cell → adds the "or ➕ to mark a new point here" option. Display-only (no behaviour/name-management change). Lazily looked up; no-op if absent. Reset to hidden in `showArReadyControls`. |
| `updateTrackingQuality(report)`                                                 | `(TrackingQualityReport) => void`          | Re-exported from [`hud-tracking-quality-panel.ts`](hud-tracking-quality-panel.ts.md) - see that sidecar for details.                                                                                                                                                                                                                                                                              |
| `hideTrackingQuality()`                                                         | `() => void`                               | Re-exported from [`hud-tracking-quality-panel.ts`](hud-tracking-quality-panel.ts.md) - see that sidecar.                                                                                                                                                                                                                                                                                          |
| `updateSyncStatus(status)` / `setAbsCompassStatus(status)` / `hideAbsCompass()` | re-exports                                 | Re-exported from [`hud-status-rows.ts`](hud-status-rows.ts.md) - see that sidecar. The `AbsCompassStatusDisplay` type is exported by the panel itself (no consumer imports it by name).                                                                                                                                                                                                           |

## UICallbacks Interface

```typescript
interface UICallbacks {
  onStartRecording: () => Promise<void>;
  onStopRecording: () => void | Promise<void>;
  onMarkRefPoint: () => Promise<void>;
  onToggleMap: () => void;
  onMapZoomIn: () => void;
  onMapZoomOut: () => void;
}
```

**Callback Details:**

- `onStartRecording` — User clicked "Start Recording"
- `onStopRecording` — User clicked "Stop Recording"
- `onMarkRefPoint` — User clicked "Mark Ref Point"
- `onToggleMap` — User clicked "Map" toggle
- `onMapZoomIn` — User clicked "+" zoom button next to map toggle
- `onMapZoomOut` — User clicked "−" zoom button next to map toggle

## DOM Elements

Expects these IDs in `index.html`:

**Required (throws if missing):**

- `btn-start`, `btn-stop`, `btn-ref-point` - Recording controls

**Optional (graceful degradation):**

- `btn-map` - Map toggle button
- `setup-modal` - Initial configuration modal
- `status-text` - Status display
- `gps-info`, `ar-info` - Sensor status displays
- `frame-count-info` - Container for frame counter (hidden by default)
- `frame-count` - Span showing the current frame count number
- The `tracking-quality*` / `tq-*` elements are owned by [`hud-tracking-quality-panel.ts`](hud-tracking-quality-panel.ts.md): see that sidecar.

## Invariants & Assumptions

- `initUI()` must be called before any other exported functions
- DOM elements must exist before `initUI()` is called
- Critical elements throw an error if missing (fail-fast pattern)
- Required elements are cached after `initUI()` to avoid redundant DOM queries
- Functions called before `initUI()` throw an error indicating the initialization order violation
- Callbacks provided by main module
- Uses Tailwind CSS classes for styling

## Tests

- Unit tests in `hud.test.ts` using jsdom environment
- Tests cover:
  - Fail-fast behavior for missing required elements
  - Initialization order enforcement (throws if functions called before `initUI()`)
  - Status/GPS/AR info display functions
  - `updateRefPointButtonLabel`: sets capture label, resets to default, no-op before initUI
  - `showArReadyControls` resets ref point button label to default
  - Graceful degradation for optional elements
- In a browser: `playwright-tests/smoke.spec.js` and `button-states.spec.js`.
