# occupancy-stack.ts

## Purpose

Builds the occupancy stack: the framework's `createEnvironmentMesh` (grid + optional persistent occluder on the recorder's own mesh worker, from the `occupancy` settings) + optional `OccupancyCubesVisualizer` + the store feed (`wire-occupancy-grid-subscribers.ts`), once, for both the live AR scene (`ar/wire-ar-scene.ts`) and the replay scene (`replay/replay-mode.ts`). The two sites differ in two inputs, which are parameters here: whether the cubes render, and the log context.

## Public API

- `wireOccupancyStack(deps: OccupancyStackDeps): OccupancyStackHandle`
  - `deps.arWorldGroup` — the alignment-riding parent (never the scene root: cells are raw WebXR coordinates).
  - `deps.store`, `deps.occupancy` (the options group as the call site sourced it), `deps.depthIntervalMs` (the cube-refresh throttle follows the depth cadence).
  - `deps.showCubes` — live: the `occupancyCubes` toggle; replay: `true`. OFF wires a no-op visualizer sink so the grid is still fed (non-visualizer consumers read it) without allocating an `InstancedMesh`.
  - `deps.viewCoverage` (default off): draw the occluder's surface in the `'view-coverage'` style in place of `occluderDebugStyle`, fed by [`wire-view-coverage.ts`](wire-view-coverage.ts.md). A parameter and not an option, because a recording carries the options. Without the persistent occluder nothing is counted. It also slows the refresh throttle to at least 1000 ms, because each new mesh costs the main thread a pause; every depth sample still goes into the grid. Replay does not set it.
  - `deps.logContext` — appended to the grid-update error log (`'during replay'`).
  - Returns `{ grid, onCapture, dispose }`. `onCapture(image)` tells the lines of a photo; null unless `viewCoverage` draws them. `dispose()` unsubscribes the feed FIRST, then releases the cubes and the occluder it fed.

## Invariants & assumptions

- **One expression for the shared numbers.** The carve threshold, the occluder's floor and the cube noise floor are all `occupancy.minConfidence`; the camera-move epsilon is `16 · cellSizeM` (one chunk edge) and is set only when a camera-relative window exists (cubes on, or the occluder with `occluderRadiusM > 0`); the refresh throttle is `depth.intervalMs`, with the view coverage at least 1000 ms.
- **The cubes are drawn before every other see-through overlay** (`renderOrder` -0.5, after a replay's accuracy ellipsoids at -1). three.js sorts the whole cube mesh by one point, usually the AR origin, so at the default order cubes behind a compass cube or a GPS marker were painted over it, depending on where the viewer stood.
- **Where the options come from is the call site's decision.** Live snapshots them at Enter-AR; replay re-reads `loadRecordingOptions()` per replay so an old recording re-quantizes at the current setting. This module never reads storage.
- **Publishing the grid stays at the LIVE call site** (`occupancy-grid-provider`): only the live grid feeds the COLMAP export, and the provider is a module-level singleton replay must not clobber.
- No input validation beyond what the constructors do: the options group arrives already clamped by `recording-options.ts`.

## Example

```ts
const stack = wireOccupancyStack({
  arWorldGroup,
  store,
  occupancy: options.occupancy,
  depthIntervalMs: options.depth.intervalMs,
  showCubes: options.visualization.occupancyCubes,
});
setOccupancyGrid(stack.grid); // live only
// ...
stack.dispose();
setOccupancyGrid(null);
```

## Tests

- `occupancy-stack.test.ts`: the option mapping for both variants (cubes on/off, occluder on/off with and without a window, its mode, skin and floor), no occluder built when it is off, the view coverage only when asked and only with an occluder, its slower refresh, the no-op sink when cubes are off, the log context, the dispose order (feed, cubes, occluder), and the disposal of the cubes and the occluder when the subscriber wiring throws (both call sites swallow that throw and never receive the handle).
- The call sites are pinned by `main.occupancy-cubes-wiring.test.ts` (live) and `replay/replay-mode.test.ts` (replay), which mock the same framework classes and local wirers this module imports.
