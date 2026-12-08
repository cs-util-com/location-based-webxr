# replay-session.ts

## Purpose

Framework-level composer that lets any consumer app replay a recorded session on
the desktop (no phone, no WebXR) with live mesh reconstruction, in a handful of
lines. The RecorderApp's replay mode and the `GpsPlusSlamJs_PhysicsDemo` both
build on it; an app adds its own layers through `wireLayers`. It lives in
`composition/` because it imports `visualization/` and `ar/`; the published
`state/replay-session` path re-exports it.

## Public API

- **`startReplaySession(options): ReplaySessionController`** — synchronous; the
  caller drives playback via the returned controller.
  - `options.actions: ReplayAction[]` — the already-loaded recorded action list.
    The loader stays a consumer concern; for a current-era zip use the framework's
    `loadActionsFromZip` (storage/zip-reader). The framework does **not** migrate
    old-era recordings (dependency direction).
  - `options.container: HTMLElement` — receives the desktop replay canvas.
  - `options.store?: SlamAppStore<ReducersMapObject>`: defaults to a fresh
    framework store with `NullStorageBackend` and `enableDevChecks:false`
    (high-throughput replay). Inject only to add app slices; it MUST carry the
    framework recording slice. Typed like the store `ReplayEngine.play` takes,
    so an app store whose root state is its own interface (the RecorderApp's
    `RecorderStore`) fits; `getStore()` still returns the framework view.
  - `options.occupancy?: ReplayOccupancyConfig` — `{ enabled=true, cellSizeM=0.15,
minObservations=1, showCubes=true, showOcclusionMesh=true, refreshIntervalMs=250 }`.
  - `options.timestampOf?: ActionTimestampReader`: how each action's pacing
    time is read, forwarded to the `ReplayEngine`; default
    `extractActionTimestamp`, which knows the framework's actions only. A
    consumer replaying recordings with timed app actions passes a reader (the
    PhysicsDemo's `recordingActionTimestamp`).
  - `options.wireLayers?: (scene: ReplaySceneHandles) => ReplaySessionLayers`:
    adds an app's own layers on the replay scene. Called once, right after
    the scene is created and before the session's own store subscribers (so
    the layers' subscribers run first on each dispatch). A throw tears the
    scene down again and is rethrown.
  - `options.onProgress?/onComplete?/onError?` — forwarded to the `ReplayEngine`.
- **`ReplaySessionLayers`**: what `wireLayers` returns.
  - `markerParent?: THREE.Group | null`: node the GPS event markers are
    parented under instead of `arWorldGroup`; `null` or absent keeps
    `arWorldGroup`.
  - `onFusedPlaced?: (marker, capturedAt) => void`: handed to the GPS
    marker scene source as its `onFusedPlaced`, as an app sets it live (for
    example a drift correction that re-places the fused markers); absent
    means no hook.
  - `mapOverlay?`: the map overlay the store-to-visuals bridge feeds
    (`StoreSubscriberDeps['mapOverlay']`); absent means no map.
  - `dispose()`: called once from the session's `dispose`.
- **`ReplaySessionController`** — `play(speedFactor=1)`, `pause()`, `resume()`,
  `setSpeed(factor)`, `getState()`, `getStore()`, `getScene()` (→ `{scene,
arWorldGroup, arpose, camera, renderer}`), `getOccupancyGrid()` (or `null`),
  `getCubesVisualizer()` (or `null`), `getOcclusionMesh()` (or `null`),
  `getActionCount()`, `dispose()`. The cubes + occlusion-mesh handles let a
  consumer's mesh-view controller toggle visibility/style live.

## Invariants & assumptions

- **Composes existing pieces only:** `initReplayScene` (non-WebXR desktop scene),
  `wireStoreSubscribers` (each alignment applied exactly, in the frame it
  arrives, through `applyReplayAlignment` + GPS event markers + recorded odom pose
  → `arpose`), `OccupancyGrid` + `OccupancyCubesVisualizer` + `OcclusionMesh` fed
  by the replayed depth stream (`subscribeReplayOccupancy`), and a `ReplayEngine`.
- **GPS-marker singleton:** points `gpsEventVisualizer` at the replay scene on
  start and restores it (`setSceneSource(null)`) on `dispose`, so a later live AR
  session is unaffected. Only one replay session may be active at a time (the
  scene + marker singletons are module-global, the same constraint as the
  RecorderApp's replay mode).
- **Coordinate frames:** cubes/occlusion mesh carry `WEBXR_TO_NUE` under
  `arWorldGroup` (raw-WebXR cells in an NUE-aligned node); `onNewOdomPose`
  converts the recorded NUE pose back to WebXR for `arpose`.
- **App layers:** recorder-specific frame tiles, ref point markers, content
  correction and the stats overlay are not built here; the RecorderApp adds
  them through `wireLayers` and passes `occupancy: { enabled: false }`, since
  it builds its occupancy stack from the user's settings.
- **Dispose order:** engine, the session's store subscribers, its occupancy
  layer, the marker scene source (back to `null`), the app's layers, then the
  scene. Every step runs even when an earlier one throws (inside the occupancy
  layer too: subscriber, cubes, occlusion mesh), and the first error propagates
  after the scene is torn down, through
  [`runAllThenThrow`](../utils/run-all-then-throw.ts.md); a second `dispose`
  does nothing.
- **A failed start releases what it built:** a throw from `wireLayers` tears
  the scene down; a throw after it (marker source, bridge, occupancy
  reconstruction, engine) detaches the bridge and the occupancy layer, restores
  the marker source and releases the app's layers and the scene, then
  rethrows. An occupancy layer that fails part-way releases the visualizers it
  already built. The start's own error is the one rethrown: a release step
  that also throws is logged as a warning.
- **Occupancy refresh** is throttled (`subscribeReplayOccupancy`); the occlusion
  mesh is meshed synchronously on the main thread via `OcclusionMesh.update` (no
  worker) — adequate for desktop replay.

## Examples

```ts
import { startReplaySession } from 'gps-plus-slam-app-framework/composition/replay-session';
import { loadActionsFromZip } from 'gps-plus-slam-app-framework/storage/zip-reader';

const entries = await loadActionsFromZip(zipBytes);
const session = startReplaySession({
  actions: entries.map((e) => e.action),
  container: document.getElementById('viewport')!,
});
await session.play(1);
// physics consumer: session.getOccupancyGrid(), session.getScene().arWorldGroup
session.dispose();
```

## Tests

- `replay-session.test.ts` — controller surface; a replayed `recordDepthSample`
  folds into the grid and refreshes the cubes (with the sample's head pose);
  a given `timestampOf` paces the replay; `wireLayers` gets the scene before
  the bridge is wired, its marker parent (or `arWorldGroup` when it gives
  none), its fused-marker hook (absent when it gives none) and map overlay
  reach the session, its `dispose` runs once between
  the marker source restore and the scene teardown, and a failing layer
  still tears the scene down; a start that fails after the layers (a failing
  occupancy setup) releases the layers, the marker source and the scene, and a
  dispose whose occupancy layer throws still releases the layers and the scene;
  occupancy-disabled builds no grid; dispose tears down the scene, restores the
  GPS-marker scene source, and detaches the occupancy subscriber. The WebGL scene
  (`initReplayScene`) and `webxr-session` are mocked (jsdom has no GL).
