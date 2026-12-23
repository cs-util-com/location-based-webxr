# `fit.ts`

**Purpose:** how the phone's track is laid onto the readings, and the middle of
a few samples.

## Public API

- `fitTrack(readings, sigma): Fit`: the turn and shift with the smallest sum of
  squared gaps, and how far the turn may still be off.
- `toPark(local, pose)`: from the phone's frame to the park.
- `middleOf(points)`: mean and median, each axis on its own.

## Invariants & assumptions

- **An illustration, not the library's solver:** plain least squares, no
  weights, no outlier rejection.
- `fitTrack` needs at least one reading, `middleOf` an odd number of points.
- `spread` is `PI` when any direction fits.

## Example

```ts
const { turn, shift, spread } = fitTrack(readings, 1.7);
```

## Tests

`fit.test.ts`: finds a known pose, one spot leaves the direction open, a stray
reading moves only the mean.
