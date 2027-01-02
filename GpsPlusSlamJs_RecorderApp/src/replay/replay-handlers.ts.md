# replay-handlers.ts

## Purpose

Encapsulates the state and the event handlers of a replay. A factory makes one object with its own private state.

## Public API

### `createReplayHandlers(): ReplayHandlers`

Factory that creates replay handlers with their own private state.

**`ReplayHandlers`** returned object:

| Method                     | Signature                                             | Description                                                                                                                                                      |
| -------------------------- | ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `startReplayForEntry`      | `(entry: SessionEntry, options?) => Promise<boolean>` | Replays a recording. `options`: `speedFactor` (1) and `ignoreLoopClosures` (false). False when it could not start: the start screen is back then. Never rejects. |
| `startReplayOfZip`         | `(zip: Blob) => Promise<boolean>`                     | Replays the finished zip of the recording on the end page. False when it could not start; no other screen is touched then. Never rejects.                        |
| `handleReplayPlayPause`    | `() => void`                                          | Toggles play/pause on the replay controller.                                                                                                                     |
| `handleReplaySpeedChange`  | `(speed: number) => void`                             | Changes playback speed.                                                                                                                                          |
| `handleReplayCameraToggle` | `() => void`                                          | Toggles orbit/FPS camera mode.                                                                                                                                   |
| `getIsReplayMode`          | `() => boolean`                                       | Returns replay mode flag.                                                                                                                                        |
| `setIsReplayMode`          | `(value: boolean) => void`                            | Sets replay mode flag.                                                                                                                                           |
| `handleReplayMapToggle`    | `() => void`                                          | Lazily creates and toggles the 2D map.                                                                                                                           |
| `reset`                    | `() => void`                                          | Clears all replay state.                                                                                                                                         |
| `leave`                    | `() => void`                                          | `reset`, and the playback controls go off the page: the way back to the end page.                                                                                |

## Invariants & Assumptions

- A replay runs on its own store, the `ReplayModeController`'s. The app's live store, and the views that follow it, are not touched. All dependencies are direct imports.
- `reset()` disposes the controller (and with it the replay store's views).
- `handleReplayMapToggle` lazily creates a `LeafletMapOverlay` on first call, using `getReplayState()` for scene/camera and `getCameraFollower()` for `mapParent`. It also calls `controller.setMapOverlay()` so the store-subscriber proxy forwards GPS updates to the overlay.

## Examples

```typescript
const replay = createReplayHandlers();
replay.setIsReplayMode(true);
const started = await replay.startReplayForEntry(entry, {
  ignoreLoopClosures: true,
});
```

## Tests

- `replay-handlers.test.ts`: the start with its options, a failed start, a finished zip there and back, every handler, and `handleReplayMapToggle` (lazy creation, toggle, guards, the overlay handed to the controller).
