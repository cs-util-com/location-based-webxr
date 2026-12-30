# replay-mode.ts

## Purpose

The single entry point for desktop replay mode. Loads actions from a zip file, creates the Recorder store, and runs them on the framework's replay session ([`startReplaySession`](../../../GpsPlusSlamJs_AppFramework/src/composition/replay-session.ts.md)), which owns the Three.js scene, the shared store-to-visuals bridge and the engine. The Recorder adds its own layers (content correction, ref point markers, frame tiles, occupancy cubes, stats overlay, measurements) through the session's `wireLayers` hook and returns a controller for the UI.

## Public API

### `startReplayMode(zipData, config): Promise<ReplayModeController>`

| Parameter                   | Type                       | Description                                                            |
| --------------------------- | -------------------------- | ---------------------------------------------------------------------- |
| `zipData`                   | `Uint8Array`               | Raw zip file bytes                                                     |
| `config.container`          | `HTMLElement`              | DOM element for the Three.js canvas                                    |
| `config.onProgress`         | `(current, total) => void` | Progress callback                                                      |
| `config.onComplete`         | `() => void`               | Completion callback                                                    |
| `config.onError`            | `(index, error) => void`   | Per-action error callback                                              |
| `config.ignoreLoopClosures` | `boolean \| undefined`     | When true, drops recorded `gpsData/revisitCorrectionReceived` at start |

### `ReplayModeController`

| Method              | Signature                             | Description                                                                                                                                                                                 |
| ------------------- | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `play(speedFactor)` | `(number) => Promise<void>`           | Start dispatching actions at the given speed                                                                                                                                                |
| `pause()`           | `() => void`                          | Pause the replay                                                                                                                                                                            |
| `resume()`          | `() => Promise<void>`                 | Resume from where we paused                                                                                                                                                                 |
| `setSpeed(factor)`  | `(number) => void`                    | Change playback speed mid-replay                                                                                                                                                            |
| `getState()`        | `() => ReplayState`                   | Get current engine state                                                                                                                                                                    |
| `getStore()`        | `() => RecorderStore`                 | Get the replay store (R6: same instance)                                                                                                                                                    |
| `getActionCount()`  | `() => number`                        | Total number of loaded actions                                                                                                                                                              |
| `setMapOverlay(o)`  | `(LeafletMapOverlay \| null) => void` | Set/clear the real map overlay target for the proxy (forwards setGpsPosition, render) and refresh the store-driven ref-point markers onto the just-attached map (via its `getLeafletMap()`) |
| `dispose()`         | `() => void`                          | Clean up scene, engine, and subscribers                                                                                                                                                     |

## Invariants & Assumptions

- **Alignment lands exactly:** `applyAlignmentMatrix` is the framework's `applyReplayAlignment`, so each alignment lands in the frame it arrives with no smoothing; replay adds none of its own. (The live AR view's alignment lerper in `ar/wire-ar-scene.ts` is the app's own choice and does not touch replay.)
- **On the framework session:** `startReplaySession` gets the Recorder store, `timestampOf: recorderActionTimestamp`, `occupancy: { enabled: false }` (the Recorder builds its own occupancy stack from the user's settings, so the cubes are not built twice) and `wireLayers`. The session's bridge is the shared `wireStoreSubscribers` with exact alignment, GPS event markers, `onNewOdomPose` and `onAlignmentSnapshot`, and no `onNewGpsPosition`.
- **R6 (Store identity):** The same `RecorderStore` instance reaches the session's `wireStoreSubscribers()` and its `ReplayEngine.play()`. This ensures dispatched actions trigger visualization updates.
- **R7 (Error handling):** `onError` from config is wired to the session's engine. Dispatch errors don't crash the loop.
- **R8 (Data flow):** `loadRecording(zipData)` → maps each entry's `.action` → `ReplayAction[]` → the session's engine.
- **Subscription order:** Redux calls listeners in subscription order, so on each dispatch the Recorder layers run before the session's bridge and the ref point listeners after it: the Recorder layers (correction, frame tiles, occupancy) subscribe inside `wireLayers`, which the session calls before its own bridge; the ref point subscribers and map markers subscribe after `startReplaySession` returns.
- **Failed wiring releases what it built:** a Recorder layer step that throws inside `wireLayers` releases the layers already wired (the same list as their dispose) and rethrows, and the session then tears the scene down. When the ref point subscribers or map markers throw after `startReplaySession` returned, the ref point unsubscribe (if wired) and `session.dispose()` run before the error is rethrown. A release that also throws is logged, so the original error is the one the caller sees.
- **Dispose order:** the controller unsubscribes the ref point subscribers and map markers, then calls the session's `dispose` (all three through `runAllThenThrow`, so a failing unsubscribe still disposes the session): engine, bridge, GPS marker scene source back to `null`, the Recorder layers (frame tiles, occupancy, stats overlay, the ref point meshes cleared while the source is still the replay scene, ref point scene source back to `null`, revisit registry, correction), then the scene. The ref point meshes are cleared because a kept mesh would be reused by the next replay's diff and stay in the disposed scene: a second replay of the same recording would show no ref points. The Recorder layers are released through the framework's `runAllThenThrow`, so a layer that throws does not stop the later ones (the stats rAF loop, the ref point scene source, the correction); the first error propagates. Dispose is synchronous, so no action is dispatched while it runs.
- Store uses `NullStorageBackend` — no persistence side effects during replay.
- **Pacing:** the engine reads each action's time through `recorderActionTimestamp` ([recorder-action-timestamp.ts](recorder-action-timestamp.ts.md)), which adds the ref point entry's mark time to the framework's `extractActionTimestamp`; the framework knows no Recorder action names.
- **Compass opt-ins are disabled for the replay store** (`enableCompassColdStartOverride`/`RotationPrior`/`WebXRConsistency` all `false`). Replay's source of truth is the recorded action stream: a session recorded WITH an opt-in on already carries the `set…Enabled(true)` action (persisted after the first `setZeroPos`), which replay re-applies. Only ENABLED opt-ins are persisted, so leaving the framework defaults (cold-start override defaults ON) would auto-enable an override a session recorded WITHOUT - breaking replay fidelity for e.g. compass-calibration captures. Disabling the auto-apply replays both on/off cases faithfully.
- **R9 / Issue #3 (Orbit auto-follow):** `onNewGpsPosition` is intentionally **not** wired. The orbit target is now driven by `onAlignmentSnapshot` (Issue #3), which fires when alignment-matrix changes create a snapshot. The snapshot NUE position ($A_k \cdot p_k$) is in scene-root space and is passed directly to `updateOrbitTarget()`. This centers the orbit camera on the system's best-estimate GPS position (coinciding with the visible red snapshot spheres) rather than tracking every odom pose.
- **AR pose replay:** the session's `onNewOdomPose` writes the recorded `odomPosition`/`odomRotation` to the replay scene's own `arpose` Object3D each time a new GPS event is dispatched, converted from NUE to WebXR space (`nueToWebXR()`, `nueQuaternionToWebXR()`) because `applyAlignmentMatrix()` composes the alignment with `WEBXR_TO_NUE`. This ensures `(alignment × W2N) × arpose_WebXR = alignment × odom_NUE` for both position and rotation. The orbit target follows `onAlignmentSnapshot`, not every odom pose.
- The session calls `initReplayScene()` once and `disposeReplayScene()` on dispose.
- **Replay scene ownership:** the replay scene is never injected into the webxr-session singleton; its live getters stay `null` during replay. The session points `gpsEventVisualizer` at the replay scene, with the markers under the correction's `arContent` (returned as `markerParent` from `wireLayers`, falling back to `arWorldGroup`); `wireLayers` points `refPointVisualizer.setSceneSource(() => scene)`. Dispose restores both to the live default (`setSceneSource(null)`) BEFORE `disposeReplayScene()`, so no marker can be parented into a disposed scene and a later live AR session gets the default wiring back.
- **Best-effort visual layers:** the frame-tile visualizer and the occupancy-grid cubes are each wired inside their own `try/catch`: a failure (e.g. zip without `frames/`, WebGL issue) logs a warning and replay continues without that layer. The zip's frame source is read before the session starts (the session wires layers synchronously); when that read fails, the frame tiles are skipped with their own warning (the frame bytes could not be read). Both layers are built by the stacks shared with the live scene (`visualization/occupancy-stack.ts` with `showCubes: true` and `logContext: 'during replay'`, `visualization/frame-tile-stack.ts` with the live `maxTiles` cap and `keep: 'nearest'`), one function each, so the carve floor, noise floor, camera-move epsilon and refresh throttle cannot drift from live. Re-dispatched `recordDepthSample` actions rebuild the voxel grid through that stack; recordings made before intrinsics capture have no `projectionMatrix`, so their grid simply stays empty. The cube visualizer is parented under the session scene's `arWorldGroup` (NOT the scene root) because the grid's cells are raw-WebXR coordinates that must ride the alignment matrix like the recorded camera path. Both layers are torn down in `dispose()`.
- **Perf stats overlay:** when `visualization.statsOverlay` is on (the one visualization toggle that applies to replay too), a Stats.js FPS/ms/MB panel row (the framework's `createPerfStatsOverlay`, `gps-plus-slam-app-framework/visualization/perf-stats-overlay`) mounts into `config.container`, driven by its own `requestAnimationFrame` loop (the framework's replay render loop is module-private; rAF fires once per browser frame, so the measured cadence equals the render cadence). Best-effort like the other layers; the rAF loop is cancelled and the overlay disposed in `dispose()`. Grid-size telemetry (`onGridSize`, ~30 s `[OccupancyGrid] <n> cells` log) is wired on the occupancy subscriber for replay parity with live.
- The `mapOverlay` subscriber dep is a **proxy** that delegates to a late-bound real overlay via `setMapOverlay()`. This allows store subscribers to forward map updates to the overlay even though the overlay is created lazily by `handleReplayMapToggle`. The proxy forwards two overlay methods: `setGpsPosition` (recenter) and `render` (the unified `MapData` trajectory snapshot). Each method uses optional chaining on the target so calls are silently dropped when no real overlay is bound.
- **Ref-point markers are store-driven, not proxied**: `wireRefPointMapMarkers` ([ui/ref-point-map-markers.ts](../ui/ref-point-map-markers.ts.md)) renders the replay store's `refPoints` state onto the overlay's Leaflet map (`getLeafletMap()`, late-bound via `setMapOverlay`, which refreshes) through the SAME renderer as the live and summary maps. The replayed `startSession` action carries the original session's start time, so its captures render red and imported sidecar points green. Torn down in `dispose()`.

- **AR-space content correction.** Replay wires the same `wireArSpaceCorrection` as the live session, on the replay store and `arSpaceCorrection.applyEnabled`: fused GPS markers go into its `arContent` group and frame tiles report through its `onPlaced`. `dispose` disposes it after restoring the marker scene source and before the replay scene is torn down. Known limit: a replay opened during live AR restores the default marker source on dispose, so live fused markers go straight under `arWorldGroup` (uncorrected) until the next Enter AR.
- **Measurements.** The recorded measurements are drawn through the same `visualization/wire-measurement-display.ts` as live, under `arContent` or the AR world group. Best-effort: a failure logs a warning and replay goes on without them. Pinned by `replay-measurements.test.ts`.
- **Revisit drift correction and "Ignore loop closures".** Replay wires the framework's `createRevisitCorrectionRegistry` in `wireRecorderLayers` (best-effort, attached to the replay store, wrapped via `ar/revisit-tile-placement.ts` so `onPlaced` composes on top of the AR-space correction hook). Recorded `gpsData/revisitCorrectionReceived` actions re-dispatch through the same store and registry logic as live, re-placing the frame tiles and updating the alignment. The fused GPS markers go to the same hook with their pose time (`onFusedPlaced` in the layers the session gets, as `wire-ar-scene.ts` sets it live), so they are re-placed too. Replay draws no QR debug objects (they are wired with the live QR recording only). The `revisitCorrection.enabled` setting is not consulted here because it gates only the live worker feed, which replay never runs; replay follows the recorded action stream unless `config.ignoreLoopClosures` is `true`, which filters out `gpsData/revisitCorrectionReceived` before the engine starts so nothing is re-placed and alignment equals an uncorrected replay. `dispose` releases the revisit registry before the AR-space correction.
- **"Ignore loop closures" is read per start.** `replay-handlers.ts` reads the checkbox from the DOM (`isIgnoreLoopClosuresChecked`) at each replay start, so a tour played from the map browser follows the box as it stands in the replay setup. With the option on, `startReplayMode` dispatches `loopClosuresIgnored(count)` ([replay-notes-slice.ts](../state/replay-notes-slice.ts.md)) into the replay store before the session starts; with the stats overlay on, the replay mounts the live revisit row (`ar/revisit-stats-row.ts`), which then reads "revisit: N recorded switches ignored" instead of dashes.
- **The registry attaches once.** Live attaches the registry again at each new recording (`followRecordings`), since one live store records many sessions; a replay store plays one recording, so one attach covers it.
- **Known limit: a second recording of one AR session.** Live, the registry's re-attach at the second recording ignores the segments seen before (`minSegment`) and bounds re-placement to objects from the first kept segment's start. A replay of that recording attaches to a fresh store with no bound, so an object placed in it before its first correction segment started could be re-placed in the replay and not live. The feed starts the segment with the recording, so this concerns at most the objects of its first moment. Not covered by a test.
- **Frame tiles are bounded by "Max frame tiles"** (`frameTileDisplay.maxTiles`, re-read per replay, 0 = unlimited): the tiles nearest the replay's position hold a picture, and a dropped one comes back when the replay returns to it. The measured memory and the alternatives are in [frame-tile-visualizer.ts.md](../visualization/frame-tile-visualizer.ts.md). The engine has no seek; `play()` again from the start is the only way back in time, and the tiles follow it.
- **Known limit without a cap ("Max frame tiles" at 0): tile decode after a frame move.** With a cap, a tile is placed and registered in the dispatch of its capture, before its picture is decoded. Without one, a frame tile is placed after its texture decodes (`frame-tile-visualizer.ts`), asynchronously. Frame tile captures and freezing frame moves (a tracking restart, an AR loop closure; a relocalization does not freeze while the AR-space hook is wired) are untimed actions, so at any replay speed where no paced pair of timed actions separates the capture from the move, the move is dispatched in the same task before the earlier tile's decode ends; the registry has frozen the old frame by then, so the late tile registers in the new frame and is later frozen at its raw pose, where live it was frozen at its corrected place. Filed in `GpsPlusSlamJs_AppFramework/docs/2026-12-08-0920-revisit-tile-decode-race-followup.md`.

## Examples

```typescript
import { startReplayMode } from './replay-mode.js';

const zipBytes = new Uint8Array(await file.arrayBuffer());
const controller = await startReplayMode(zipBytes, {
  container: document.getElementById('replay-container')!,
  onProgress: (current, total) => updateUI(`Action ${current}/${total}`),
  onComplete: () => showToast('Replay complete'),
  onError: (index, err) => showToast(`Action ${index} failed: ${err.message}`),
});

await controller.play(5); // 5x speed
controller.setSpeed(10); // change to 10x mid-replay
controller.pause();
await controller.resume();
controller.dispose();
```

## Tests

- Unit tests: [replay-mode.test.ts](replay-mode.test.ts) — covering:
  - Data flow: zip → actions → store (R8)
  - Scene initialization with container
  - Visualizer scene-source wiring (points `gpsEventVisualizer`/`refPointVisualizer` at the replay scene; dispose restores the live default)
  - Replay runs through the framework session with the Recorder store, `recorderActionTimestamp` and the framework occupancy off
  - Subscription order: the Recorder layers before the shared bridge, the ref point map markers after it
  - Dispose releases the later Recorder layers (stats rAF loop, ref point scene source, correction) and the scene when the frame tiles throw
  - Dispose still disposes the session when the ref point map markers fail to unsubscribe
  - A ref point wiring failure after the session started disposes the session
  - A Recorder layer step that throws releases the layers already wired and the scene
  - Store identity for subscribers (R6)
  - Controller API shape
  - Action count
  - Play dispatches to store
  - Progress and complete callbacks
  - A ref point entry paced by its mark's time (the Recorder's timestamp reader)
  - Dispose lifecycle
  - Error handling wiring (R7)
  - Pause/resume
  - Speed changes
  - `setMapOverlay` proxy delegation, null clearing, forwarding of `render` (MapData), and the ref-point map-marker wiring (late-binding `getLeafletMap`, refresh on attach, unsubscribe on dispose)

- [replay-frame-tile-memory.test.ts](replay-frame-tile-memory.test.ts): the frame tiles' textures, bytes and decodes in a real replay on a synthetic walk.
- The AR content correction is wired with the replay store and setting, markers go into `arContent`, tiles get `onPlaced`, and dispose releases it.
- Integration tests: [replay-revisit-correction.test.ts](replay-revisit-correction.test.ts): a recording with a relocalization and a drift correction replays with the frame tile, the cyan fused markers and a marked ref point where the live wiring (as `wire-ar-scene.ts`) put them, and a third run with the corrections ignored shows the correction moved each of them (it also catches ref points missing in a second replay); `ignoreLoopClosures: true` drops `gpsData/revisitCorrectionReceived` so nothing is re-placed and the alignment matches an uncorrected replay; the ignored count is noted in the replay store and shown on the stats row, and the row is cleared on dispose.
