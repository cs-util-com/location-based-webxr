# environment-mesh.ts

## Purpose

One way for an app to get the environment mesh: the occupancy grid, the mesh
built from it and the depth feed as one unit with one lifetime. The physics
demo, the RecorderApp's occupancy stack and [`createMeshSurface`](mesh-surface.ts.md)
build on it, so a fix to the wiring reaches all of them.

## Public API

- `createEnvironmentMesh(options) → EnvironmentMesh` (or `EnvironmentGrid` when
  `mesh` may be null). Options:
  - `parent` - the world group the mesh hangs under.
  - `cellSizeM?`, `minConfidence?` - default `DEFAULT_OCCUPANCY_CELL_SIZE_M` and
    `DEFAULT_OCCUPANCY_MIN_OBSERVATIONS`. `minConfidence` is the carve guard AND the
    floor a cell needs to be meshed.
  - `mesh` - `{ meshMode, debugStyle, radiusM, occlude? }`, the options of
    [`createOccluderSink`](../visualization/occluder-sink.ts.md) without the floor;
    `null` feeds the grid and builds no mesh and no worker.
  - `createWorker?` - the app's `createOccluderMeshWorker(...)`; absent, the mesh is
    built on the main thread, inside the refresh.
  - `feed(grid, sink) → stop` (`EnvironmentFeed`) - starts the depth subscription; called
    once, after the mesh exists, so it may refresh at once. When `stop` carries a
    `reset()`, `clear()` calls it.
  - `createSink?` - for tests.
- `EnvironmentGrid` - `grid`; `clear()` resets the feed and empties the grid and the mesh
  (after a tracking restart); `dispose()` stops the feed, then releases the mesh and its worker
  (idempotent).
- `EnvironmentMesh` adds:
  - `mesh()`, `occlusionMesh()`, `triangleCount()` - of the CURRENT mesh. `rebuild`
    replaces it, so read them each time.
  - `rebuild(meshMode?)` - a new mesh in the given or the current mode, filled from the
    grid; the old mesh and worker are released. Without a worker it is filled before the
    call returns; with one it is empty until the worker answers. No-op once disposed.
  - `setDebugStyle(style)` - live; it survives a `rebuild`.
  - `remesh()` - mesh the grid now (a worker's result follows later).
- Errors: `RangeError` for an invalid cell size or floor (the grid's own check); what
  `feed` or its `stop` throws passes through, after the mesh and the worker are
  released. A mesh that cannot be built is logged and costs that one refresh.

## Invariants & assumptions

- **One confidence floor.** A cell solid enough to be drawn cannot be erased by one
  deeper reading. With two numbers the drawn surface flickers at silhouettes.
- **The feed is a callback, not options.** The apps differ in which subscriber they use,
  how often it re-meshes and what else it drives (the recorder's also refreshes its
  debug cubes and starts afresh at a new recording). Options for all of that would mostly
  be unused by any one caller.
- **The feed keeps one `sink`** across rebuilds: it forwards to the current mesh.
- **The window outlives a broken pose.** A refresh without a usable camera position (none,
  or one that is not finite) keeps the window of the last usable one, and so do `remesh()`
  and `rebuild()`: an occluder never reaches past `radiusM` because tracking stopped. A
  position with a broken orientation is usable, the window has no direction. A `clear`
  forgets the window. From then on, and at the start, a refresh meshes the whole grid
  until one brings a usable position.
- **The feed keeps the pose between refreshes**, because it is throttled and sees samples
  this mesh does not. It must hand on the last usable one
  ([`latestUsablePose`](../visualization/viewer-pose.ts.md)), not the newest: otherwise a
  broken sample at the end of each burst keeps the whole grid meshed, refresh after refresh.
- **A `clear` resets the feed first.** A refresh still waiting for the throttle would bring
  back a pose of the frame that is gone. A feed without a `reset` has to do this itself.
- `occlude: false` holds through a skin change and a rebuild (the mesh adds a new skin
  visible by itself).
- The mode is fixed when a mesh is built, so changing it means a new mesh; a shadow
  receiver has to be given to that new mesh again.

## Examples

```ts
const environment = createEnvironmentMesh({
  parent: arWorldGroup,
  mesh: { meshMode: 'smooth', debugStyle: 'off', radiusM: 0 },
  feed: (grid, sink) =>
    subscribeReplayOccupancy({
      store,
      grid,
      onRefresh: (pose) => sink.refresh(grid, pose),
    }),
});
const triangles = environment.occlusionMesh().getTriangles(); // a collider's input
// ... at the session end:
environment.dispose();
```

## Tests

- `environment-mesh.test.ts` (real grid, mesher and mesh; the feed driven by hand): the
  defaults, one floor for carving and meshing, the release when the feed fails to start
  or to stop, the teardown order, rebuild (mode, skin, window, worker), the window with
  radii of 1, 3 and 6 m (kept on a NaN, an infinite and a missing position, moved by a
  usable one that returns or has a NaN orientation, the whole grid before the first), the
  hidden mesh
  staying hidden, `clear` (with the feed's reset, with and without a mesh), and the grid
  without a mesh. The throttled feed in front of it is covered by `mesh-surface.test.ts`.
- `environment-mesh.property.test.ts`: after any order of samples, mode and skin changes
  the mesh is exactly the mesher's output for the current grid in the current mode.
