# Plan: one way for an app to get the environment mesh

## The problem

Three places build the same chain by hand: an occupancy grid whose carving is
guarded at the confidence floor the mesh uses, a mesh owner, and a depth
subscription that re-meshes, plus the teardown in the right order.

- `GpsPlusSlamJs_PhysicsDemo/src/occupancy-view.ts`
- `GpsPlusSlamJs_RecorderApp/src/visualization/occupancy-stack.ts`, through the
  app's own `occluder-sink.ts` adapter
- `src/ar/mesh-surface.ts` in this package

The copies have drifted already: only the recorder releases the mesh when the
subscription throws while it starts. In the other two the mesh stays under the
world group with nobody holding it.

## What the callers differ in

- **Parent, cell size, confidence floor**
  - Physics demo: the world group; framework defaults, both overridable.
  - Recorder: the world group; both from the settings.
  - Mesh surface: the caller's parent; framework defaults.
- **Mesh mode**
  - Physics demo: from the page, switched live.
  - Recorder: from the settings, fixed.
  - Mesh surface: `smooth`, fixed.
- **Debug skin**
  - Physics demo: from the page, switched live.
  - Recorder: from the settings, fixed.
  - Mesh surface: `off`.
- **Window radius**
  - Physics demo: none, balls rest where the camera no longer is.
  - Recorder: from the settings, 0 for none.
  - Mesh surface: 6 m.
- **Occlusion**
  - Physics demo: always on.
  - Recorder: on, or no mesh at all while the grid is still fed.
  - Mesh surface: off by default (a hidden pick target), on by option.
- **Meshing thread**
  - Physics demo: main thread.
  - Recorder: its own worker file.
  - Mesh surface: the app's worker, else the main thread.
- **Subscription**
  - Physics demo: `subscribeReplayOccupancy` at its default 250 ms, with a count
    of the samples for the status line.
  - Recorder: its own subscriber, at the depth interval, which also drives the
    debug cubes, empties everything at a new recording, skips settled grids and
    logs the grid size.
  - Mesh surface: `subscribeReplayOccupancy` at 1000 ms, errors logged.

## The options considered

- **A. Leave the three as they are.** No new API. Each fix to the pairing of the
  two confidence floors, the teardown or the release after a failed start has to
  be made three times.
- **B. One function that takes the store and describes the subscription by
  options** (store, refresh rate, error handler, sample counter, plus an
  override). That is eleven options, and the recorder still needs the override,
  because its subscriber does four things the framework's does not. Most of the
  options would then be dead for one caller or another.
- **C. One function that takes the subscription as a callback**,
  `feed(grid, sink) => stop`. Seven options, one of them a test seam. The caller
  names its subscriber in one expression; the function owns when it starts and
  ends.

**Chosen: C.** The subscribers themselves are already shared functions, or
rightly different (the recorder's), so what the copies repeat is not the
subscription's body but its place in the lifetime. B would move three clear
calls into flags. The case against C: two callers still write a five-line
`subscribeReplayOccupancy` call. Those lines hold only what differs (rate, error
handling, counting), so there is no fix in them that another copy could miss.

## The function

`createEnvironmentMesh(options)` in `src/ar/environment-mesh.ts`:

- `parent`, `cellSizeM?`, `minConfidence?` (framework defaults)
- `mesh`: `{ meshMode, debugStyle, radiusM, occlude? }`, or `null` for a grid
  without a mesh
- `createWorker?`: absent, the mesh is built on the main thread
- `feed(grid, sink)`: starts the subscription, returns its stop function
- `createSink?`: for tests

It returns the grid, the current mesh, `rebuild(mode?)`, `setDebugStyle`,
`remesh`, `clear` and `dispose`. It guarantees what the copies each had to get
right: one confidence floor for carving and meshing, the mesh released when the
feed fails to start, the feed stopped before what it feeds is released, and a
replaced mesh filled at once from the same grid.

The mode is switched by building a new mesh, as the physics demo does today:
the shadow receiver depends on a new mesh appearing.

## What each caller passes

- **Physics demo**: `parent`, its two overrides, `mesh: { meshMode, debugStyle,
radiusM: 0 }`, a feed that counts samples. It meshes through
  `createOccluderSink` instead of `OcclusionMesh.update`; both give the same
  bytes, which a test pins for all three modes.
- **Recorder**: `parent`, `cellSizeM` and `minConfidence` from the settings,
  `mesh` from the settings or `null`, its worker, and its own subscriber as the
  feed. The debug cubes stay in `occupancy-stack.ts`, since only the recorder has
  them. Its `occluder-sink.ts` adapter only renamed settings for the framework
  and becomes unreachable, so it goes.
- **`createMeshSurface`**: builds on it. It keeps what is its own: picking,
  smoothing, frame times. It passes `mesh: { meshMode: 'smooth', debugStyle:
'off', radiusM: 6, occlude }`, its worker and the feed at 1000 ms.

## The triangle accessor

`OcclusionMesh.getTriangles(): { positions, indices } | null` stays in the plan.
The physics demo reads the attributes from the three.js mesh itself, with
conversions for array types the mesh never holds. The framework stays free of any
physics engine: it hands out two typed arrays.

## Steps

1. Pin each caller's behaviour with tests that do not depend on which internal
   call builds the mesh, green on the code before the move.
2. Add the function, and the accessor.
3. Move the physics demo, the recorder and the mesh surface, one at a time.

## What it cost, measured after the move

Lines without comments and blank lines, before and after:

- `occupancy-view.ts` 103 to 82, `physics-runtime.ts` 101 to 83
- `occupancy-stack.ts` 86 to 82, the recorder's `occluder-sink.ts` 43 to 0
- `mesh-surface.ts` 210 to 186
- `environment-mesh.ts` 0 to 134, plus the triangle accessor and the
  main-thread default in the files they belong to

So the callers lose 110 lines and the framework gains more than that: this is
**more code in total**, not less. What it pays for: the two confidence floors,
the release after a failed start and the teardown order exist once, two callers
gain the release they lacked, and a fourth app gets the mesh in one call. The
weakest case is the recorder, whose own stack file hardly shrinks; its gain is
the adapter that goes. If no further app ever uses the function, leaving the
three alone would have been the cheaper choice.

## Not part of this

- `src/composition/replay-session.ts` builds a fourth, similar chain, with an
  unguarded grid and a merged-cube mesh. Moving it would change what a replay
  draws, so it needs its own decision
  ([follow-up](2026-12-22-0115-replay-session-unguarded-carving-followup.md)).
- `GpsPlusSlamJs_OsmDemo/src/ar-depth-pipeline.ts` builds a grid without a mesh
  and without a store; it has nothing to share here.
