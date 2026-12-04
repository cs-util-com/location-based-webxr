# replay-handlers.ts

## Purpose

Encapsulates all replay-mode state and event handlers extracted from `main.ts` (Finding #7 decomposition). Provides a factory function that creates a self-contained replay handler object with its own private state.

## Public API

### `createReplayHandlers(): ReplayHandlers`

Factory that creates replay handlers with their own private state.

**`ReplayHandlers`** returned object:

| Method                       | Signature                                              | Description                                                                                                                                                                                     |
| ---------------------------- | ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `handleReplayScenarioChange` | `(scenarioName: string) => Promise<void>`              | Lists session ZIPs in selected scenario (directory + cache).                                                                                                                                    |
| `handleReplaySessionSelect`  | `(index: number) => Promise<void>`                     | Stores selected index; loads GPS path and shows preview map.                                                                                                                                    |
| `handleStartReplay`          | `(speedFactor: number) => Promise<void>`               | Reads ZIP, starts replay orchestrator, replaces store.                                                                                                                                          |
| `startReplayForEntry`        | `(entry: SessionEntry, speedFactor?) => Promise<void>` | Replay a specific recording directly (map-browser single-tour playback, Step 4C). Bypasses the dropdown/list selection; shares the same start core as `handleStartReplay`. Speed defaults to 1. |
| `handleReplayPlayPause`      | `() => void`                                           | Toggles play/pause on the replay controller.                                                                                                                                                    |
| `handleReplaySpeedChange`    | `(speed: number) => void`                              | Changes playback speed.                                                                                                                                                                         |
| `handleReplayCameraToggle`   | `() => void`                                           | Toggles orbit/FPS camera mode.                                                                                                                                                                  |
| `getSessionEntries`          | `() => SessionEntry[]`                                 | Returns current session list.                                                                                                                                                                   |
| `getSelectedSessionIndex`    | `() => number`                                         | Returns selected session index.                                                                                                                                                                 |
| `getIsReplayMode`            | `() => boolean`                                        | Returns replay mode flag.                                                                                                                                                                       |
| `setIsReplayMode`            | `(value: boolean) => void`                             | Sets replay mode flag.                                                                                                                                                                          |
| `setReplayZipScenariosCache` | `(cache: ScenarioSessionMap) => void`                  | Sets the zip→scenario cache (populated by `handleOpenFolder`).                                                                                                                                  |
| `handleReplayMapToggle`      | `() => void`                                           | Lazily creates & toggles 2D map overlay (Issue 4).                                                                                                                                              |
| `reset`                      | `() => void`                                           | Clears all replay state.                                                                                                                                                                        |

## Invariants & Assumptions

- A replay runs on its own store, the `ReplayModeController`'s. The app's live store, and the views that follow it, are not touched. All dependencies are direct imports.
- `handleReplayScenarioChange` merges directory-listed sessions with cached metadata-discovered sessions, deduplicating by filename.
- `reset()` disposes the controller (and with it the replay store's views) and destroys any active preview map.
- `handleReplaySessionSelect` loads GPS coordinates from the selected session's zip file via `loadGpsPathFromBlob()`, destroys any previous preview map, and renders a new one using `createPreviewMap()`. If GPS extraction yields no points, the preview container is hidden.
- `handleReplayMapToggle` lazily creates a `LeafletMapOverlay` on first call, using `getReplayState()` for scene/camera and `getCameraFollower()` for `mapParent`. It also calls `controller.setMapOverlay()` so the store-subscriber proxy forwards GPS updates to the overlay.

## Examples

```typescript
import { createReplayHandlers } from './replay/replay-handlers';

const replay = createReplayHandlers();

// In main() when WebXR not supported:
replay.setIsReplayMode(true);
initReplayUI({
  onScenarioChange: (name) => void replay.handleReplayScenarioChange(name),
  onSessionSelect: (i) => void replay.handleReplaySessionSelect(i),
  onStartReplay: (speed) => void replay.handleStartReplay(speed),
  onPlayPause: replay.handleReplayPlayPause,
  onSpeedChange: replay.handleReplaySpeedChange,
  onCameraToggle: replay.handleReplayCameraToggle,
});
```

## Tests

- Unit tests: `replay-handlers.test.ts` — covering all handlers, state management, error paths, `handleReplayMapToggle` (lazy creation, toggle, guard paths, setMapOverlay wiring), and `handleReplaySessionSelect` (GPS path loading, preview map creation/destruction, empty/out-of-range guards).
