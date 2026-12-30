# `state/measurements-view.ts`

## Purpose

Works out everything that is shown of the measurements from their rays: places, lengths, areas, quality.

## Public API

- `selectMeasurementsView(state): MeasurementsView`, the same object for the same state:
  - `measurements`: each with `points`, `segments`, `totalM`, `area` (null for a line) and `isUncertain`.
  - `active`: the line new points go to. `open`: the point being aimed at, with its rays and its quality.
  - `canAddRay`, `canUndo`, and `closeProblem`: why the active line cannot become an area, or null.
- `qualityOf(rays)`: `measurePoint` of the framework, worked out once per list of rays.

## Invariants and assumptions

- Places are in the odometry frame of the AR world group (NUE) as it is now. `open` alone is raw WebXR, for the guidance.
- **After a relocalization** older points are carried over by `selectCorrectionTrack`, so marks and numbers agree, and the framework's own corrected content too.
- **`isUncertain`** says that the tracking moved its frame between the points: the correction is an estimate, and after a restart of the tracking there is none.
- **`isWeak`** is judged from the rays now, not stored.
- `errorM` of a length comes from its two points. The drift of the tracking over a long way is not in it.
- A finished point whose rays do not meet (only possible in an edited recording) is left out.

## Example

```ts
const { active } = selectMeasurementsView(store.getState());
active?.segments.map((s) => s.lengthM);
```

## Tests

`measurements-view.test.ts`: known marks, a relocalization, weak and missing points, reuse. `measurements-replay.test.ts`: the same view after a replay.
