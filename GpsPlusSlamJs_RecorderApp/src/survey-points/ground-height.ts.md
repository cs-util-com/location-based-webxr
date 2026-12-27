# `survey-points/ground-height.ts`

## Purpose

Finds the scene height of the ground under the user, where the survey point symbols stand. The register gives no height, and scene height is absolute altitude.

## Public API

- `cameraInScene(cameraPosition, alignment) -> THREE.Vector3`: the camera in the scene (x north, y up, z east). `cameraPosition` is raw WebXR. Without an alignment the AR frame is taken as it is, which is how the scene draws it then.
- `groundHeight({ cameraPosition, cameraSceneY, grid, previous }) -> number`: the camera's scene height less its height above the floor.
  - The floor comes from the framework's `estimateFloor` when its confidence is at least 0.5, else the phone is taken to be 1.5 m above the ground.
  - `previous` is returned when the new height differs by 0.3 m or less.

Neither throws for finite input.

## Invariants and assumptions

- **The alignment comes from the store,** not from the drawn camera: the drawn world moves to a new alignment over several frames, so a height read from it would lag.
- **One height for all symbols.** On a slope a distant symbol stands above or below the real ground and becomes right as the user walks up to it.
- **1.5 m, 0.5 and 0.3 m are single values,** provisional until tried outdoors. The estimator's sidecar gives a median camera height of 1.67 m over 90 recordings; any value from 1.3 to 1.7 m moves a symbol by at most 0.2 m, less than half its height.

## Example

```ts
const camera = cameraInScene(position, selectAlignmentMatrix(state));
groundY = groundHeight({
  cameraPosition: position,
  cameraSceneY: camera.y,
  grid: getOccupancyGrid(),
  previous: groundY,
});
```

## Tests

- `ground-height.test.ts`: a measured floor, the fallback, the dead band, and an alignment that lifts the scene.
