# symmetric3.ts

## Purpose

Eigenvalues of a symmetric 3x3 matrix in closed form: how far a cloud of points spreads along its thinnest and its longest axis, and which way the thinnest one points. And its inverse, and its value along a direction.

## Public API

- `Symmetric3`: `[xx, xy, xz, yy, yz, zz]`.
- `outerSum(vectors, weights?)`: the sum of `w * v * vT`.
- `eigenRange(m)`: `{ min, max }`.
- `inverseOf(m)`: not finite when there is none.
- `squareAlong(m, v)`: `vT * m * v`; for a covariance and a unit vector the variance that way.
- `smallestAxis(m)`: the unit axis of the smallest eigenvalue, or null when several axes share it (points on one line, a round cloud). Its sign is arbitrary.

## Invariants & assumptions

- Pure. NaN goes in and comes out.
- "Share it" means within 1e-9 of the largest eigenvalue squared: far below what a measured corner is off, far above rounding.

## Example

```ts
smallestAxis(
  outerSum([
    [1, 0, 0],
    [0, 0, 1],
  ])
); // [0, 1, 0] or [0, -1, 0]
```

## Tests

`symmetric3.test.ts`, and through its callers `measured-point.test.ts` and `measured-shape.test.ts`.
