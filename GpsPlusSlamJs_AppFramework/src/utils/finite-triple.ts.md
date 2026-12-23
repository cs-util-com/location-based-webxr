# finite-triple.ts

## Purpose

One test of whether three components can be computed with. It stands in front
of the camera positions, measured surface points and colours of the
reconstruction, where one NaN would poison every sum it enters.

Deep import only: `gps-plus-slam-app-framework/utils/finite-triple`.

## Public API

- `isFiniteTriple(v: ArrayLike<number> | null | undefined): boolean`: true when
  components 0, 1 and 2 are finite numbers. A missing or a too short `v` is
  false; never throws.

## Invariants and defensive measures

- Never coerces: a string component is not finite.
- Components past the third are not looked at.
- It takes an array because its callers hold one. A three.js `Vector3` passes
  `toArray()`; that costs one small array per call, about 0.03 to 0.05
  microseconds on a desktop, which a call per frame can afford.
- In the loops that run it per cell or per depth point (the mesher's centroids,
  the grid's colours) it costs what a private copy cost: medians of seven runs
  at 3,600 and 40,000 cells lay within the spread of the runs.

## Examples

```ts
if (!isFiniteTriple(sample.cameraPos)) return 0; // nothing to fold
```

## Tests

- `finite-triple.property.test.ts`: any finite triple in a plain or a typed
  array; one broken component on any axis; missing, short and non-numeric input.
- Users: `ar/occupancy-grid.ts`, `ar/occupancy-mesher.ts`,
  `ar/floor-estimator.ts`, `ar/surface-smoothing.ts`,
  `visualization/viewer-pose.ts`.
