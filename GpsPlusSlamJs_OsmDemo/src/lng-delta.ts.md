# `lng-delta.ts`

## Purpose

The difference of two longitudes on the shorter way round, for whatever measures
near longitude 180: there two places a street apart differ by almost 360 degrees.

## Public API

- `lngDelta(a, b) -> number`: `a - b` in degrees, wrapped to [-180, 180). NaN for
  an input that is not finite.

## Invariants and assumptions

- Nothing is validated: both inputs are longitudes the page already holds.
- The wrap costs a few bits: two equal longitudes give exactly 0, others are good
  to about 1e-13 degrees, far under a millimetre.

## Examples

```ts
lngDelta(-179.9, 180); // 0.1
```

## Tests

`lng-delta.test.ts`: both sides of the antimeridian, and an ordinary pair.
`city-surroundings.test.ts` and `worker/cell-order.test.ts` use it on map cells.
