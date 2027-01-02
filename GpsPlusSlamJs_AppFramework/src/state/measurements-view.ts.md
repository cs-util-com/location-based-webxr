# `state/measurements-view.ts`

## Purpose

Works out everything that is shown of the measurements from their rays: places, lengths, areas, quality.

## Public API

- `selectMeasurementsView(state): MeasurementsView` for a state with `measurements` and, for relocalizations, `arSpaceCorrection`; the same object for the same state:
  - `measurements`: each with `points`, `segments`, `totalM`, `area` (null for a line) and `isUncertain`.
  - `active`: the line new points go to. `open`: the point being aimed at, with its rays and its quality.
  - `canAddRay`, `canUndo`, and `closeProblem`: why the active line cannot become an area, or null.

## Invariants and assumptions

- Places are in the odometry frame of the AR world group (NUE) as it is now. `open` alone is raw WebXR, for the guidance.
- **After a relocalization** older points are carried over by `selectCorrectionTrack`, so marks and numbers agree, and the framework's own corrected content too.
- **`isUncertain`** says that the tracking moved its frame between the points: the correction is an estimate, and after a restart of the tracking there is none.
- **`isWeak`** is judged from the rays now, not stored.
- **`errorM` of a length** is that of its two points along the line between them (`errorAlongM` of `measured-point`), turned with them by a relocalization. So a width measured from the front is exact to centimetres although its points are not in depth. It ends no point: at a corner the next length runs another way. It holds for short lengths as well: an error in depth tilts the measured line, and the error along it grows with it. The drift of the tracking over a long way is not in it.
- A finished point whose rays do not meet (only possible in an edited recording) is left out.

## Example

```ts
const { active } = selectMeasurementsView(store.getState());
active?.segments.map((s) => s.lengthM);
```

## Tests

`measurements-view.test.ts`: known marks, a relocalization, weak and missing points, the error of a length by its direction, reuse. `measurements-replay.test.ts` of the RecorderApp: the same view after a replay.
