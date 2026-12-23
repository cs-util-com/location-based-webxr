# viewer-pose.ts

## Purpose

The camera pose that places a viewer-local window (the occluder's radius, the
debug cubes' neighbourhood), the one test of whether a pose can place it, and
the one rule for which pose to keep. A module of its own because the sinks, the
mesh that owns them and both depth feeds must answer these the same way.

## Public API

- `ViewerPose` - `{ cameraPos: [x, y, z]; cameraRot?: [x, y, z, w] }`, raw WebXR: the
  frame of the occupancy grid's cells.
- `hasUsablePosition(pose) → pose is ViewerPose` - true when there is a pose and its
  position is finite. Null, undefined and a malformed pose (no position, or one with
  fewer than three components) are not usable; never throws.
- `latestUsablePose(kept, next) → ViewerPose | undefined` - `next` when it is usable, else
  `kept`; what a depth feed and the mesh remember between two refreshes. It returns the
  object it was given, so pass a pose, not a whole depth sample.

## Invariants & assumptions

- The orientation is not asked for: a window is a sphere, so a pose with a broken
  orientation still places it.
- What to do without a usable position is the caller's choice:
  [`createOccluderSink`](occluder-sink.ts.md) meshes the whole grid,
  [`createEnvironmentMesh`](../ar/environment-mesh.ts.md) and the depth feeds keep the last
  usable pose, the
  [cube visualizer](occupancy-cubes-visualizer.ts.md) draws a random subset.

## Examples

```ts
lastPose = latestUsablePose(lastPose, pose);
```

## Tests

- `viewer-pose.property.test.ts`: any finite position is usable whatever the orientation;
  one non-finite component on any axis makes it unusable; no pose and a malformed one are
  not usable; the pose kept over any stream is its last usable one.
- `environment-mesh.test.ts`, `occluder-sink.test.ts` and the RecorderApp's
  `wire-occupancy-grid-subscribers.test.ts` pin what each caller does with the answer.
