# `survey-points/wire-survey-point-display.ts`

## Purpose

Shows the survey points of the store in the AR scene and keeps them right while the user walks.

## Public API

- `wireSurveyPointDisplay({ store, scene, getGrid, getCameraPosition }) -> dispose`: draws at once and at every change until `dispose`, which removes everything. Never throws into a dispatch.
  - `getGrid`: the live occupancy grid, or null.
  - `getCameraPosition`: the camera in the raw WebXR frame, or null while tracking is lost.

## When and what it draws

- **When** the points, the GPS zero or the last fix change, so about once a second.
- **Which:** the 200 points nearest to the last fix (`nearest-survey-points.ts`).
- **Where:** by GPS in `scene`, like the reference points, so a new zero moves them through the same conversion. All stand at one height, the ground under the user (`ground-height.ts`).
- **Nothing** without a zero, without a fix, or before the first camera pose.

## Invariants and assumptions

- It reads the store only and dispatches nothing: `gpsData` and `refPoints` are never touched.
- Camera place and height are taken from the alignment in the store at each fix. While tracking is lost, the last ones stay.
- It is attached through `followRecordings`, so a new recording starts with an empty scene and no height from the last one.
- A replay does not wire it.

## Example

```ts
const dispose = wireSurveyPointDisplay({
  store,
  scene,
  getGrid: getOccupancyGrid,
  getCameraPosition: () => null,
});
```

## Tests

- `wire-survey-point-display.test.ts`: a new zero, no zero, a walk through a box with more than 200 marks, the floor of the live grid, the label as the user walks, a changed alignment, a lost pose, a new recording, the detach, and that other slices stay the same objects.
