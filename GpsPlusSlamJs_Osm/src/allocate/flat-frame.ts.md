# `allocate/flat-frame.ts`

## Purpose

`enuFrameAt` of this package, made safe for a field that lies across 180
degrees of longitude. There one corner has 179.999 and the next -179.999, and
the plain frame puts them once around the world apart.

## Public API

- `flatFrameAt(origin): EnuFrame`: the same frame, x to the east and y to the
  north in metres. It never throws. `toLatLng` answers from -180 to 180.

## Invariants & assumptions

- Away from 180 degrees every number is the same as from `enuFrameAt`, to the
  last bit.
- **Good for a few kilometres.** At 3,000 m, the longest distance two kinds can
  keep, there are two errors (the test holds the numbers):
  - Two planes disagree, because each takes the length of a degree at its own
    origin: up to 0.65 m at 50 degrees and 1.49 m at 70. It grows with the
    square of the distance, so at 300 m it is below 1 cm and 2 cm.
  - Each is off the real earth by half of that, because it is flat: up to
    0.33 m at 50 degrees and 0.75 m at 70. All devices are off alike, so they
    still agree with each other.

## Examples

```ts
flatFrameAt({ lat: -16.8, lng: 179.9999 }).toEnu({ lat: -16.8, lng: -179.9999 })
  .x; // 21
```

## Tests

`flat-frame.test.ts`: both ways across 180 degrees, equal numbers
elsewhere, and both errors at 3,000 m.
