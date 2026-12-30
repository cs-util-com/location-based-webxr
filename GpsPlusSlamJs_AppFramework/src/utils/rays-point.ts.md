# rays-point.ts

## Purpose

The point where rays meet, by least squares. One implementation for the size of a printed code from parallax and for points measured by hand.

## Public API

- `raysPoint(origins, directions, weights?): Vector3 | null`: the point with the smallest (weighted) sum of squared distances to all lines. Null for parallel lines and for input that is not finite.

## Invariants & assumptions

- `directions` are unit vectors, and the lists are equally long; neither is checked.
- The lines have no beginning: a point behind an origin is a valid answer. Callers check that it lies ahead.
- Only the ratio of the weights matters. Without weights every line counts 1, which gives bit for bit what the code size always used.

## Example

```ts
raysPoint(
  [
    [0, 0, 0],
    [1, 0, 1],
  ],
  [
    [0, 0, 1],
    [-1, 0, 0],
  ]
); // [0, 0, 1]
```

## Tests

`measured-point.property.test.ts` (weights, parallel lines) and, through its callers, `measured-point.test.ts` and `ar/qr/qr-size-parallax.test.ts`.
