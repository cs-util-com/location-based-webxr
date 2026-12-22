# viewer-pose.ts

## Purpose

The camera pose that places a viewer-local window (the occluder's radius, the
debug cubes' neighbourhood), and the one test of whether a pose can place it.
A module of its own because the sinks, the mesh that owns them and the
RecorderApp's grid wiring must answer that question the same way.

## Public API

- `ViewerPose` - `{ cameraPos: [x, y, z]; cameraRot?: [x, y, z, w] }`, raw WebXR: the
  frame of the occupancy grid's cells.
- `hasUsablePosition(pose) → pose is ViewerPose` - true when there is a pose and its
  position is finite. Accepts null and undefined; never throws.

## Invariants & assumptions

- The orientation is not asked for: a window is a sphere, so a pose with a broken
  orientation still places it.
- What to do without a usable position is the caller's choice:
  [`createOccluderSink`](occluder-sink.ts.md) meshes the whole grid,
  [`createEnvironmentMesh`](../ar/environment-mesh.ts.md) keeps the last usable pose, the
  [cube visualizer](occupancy-cubes-visualizer.ts.md) draws a random subset.

## Examples

```ts
if (hasUsablePosition(pose)) lastPose = pose;
```

## Tests

- `viewer-pose.property.test.ts`: any finite position is usable whatever the orientation;
  one non-finite component on any axis makes it unusable; no pose is not usable.
- `environment-mesh.test.ts`, `occluder-sink.test.ts` and the RecorderApp's
  `wire-occupancy-grid-subscribers.test.ts` pin what each caller does with the answer.
