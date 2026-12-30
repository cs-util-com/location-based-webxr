# solve-linear.ts

## Purpose

A small dense linear solver for the few unknowns of a pose or a meeting point.

## Public API

- `solveLinear(A, b): number[] | null` solves `A * x = b` by Gaussian elimination with partial pivoting. `A` is `n x n`, row-major (length `n * n`), `b` has length `n`. Null for a singular matrix, a size that does not fit, and a solution that is not finite.

## Invariants & assumptions

- The inputs are not changed.
- A pivot below 1e-12 counts as zero. That is an absolute limit, so scale a system whose entries are all tiny.

## Example

```ts
solveLinear([2, 1, 1, 3], [3, 5]); // [0.8, 1.4]
```

## Tests

`ar/qr/planar-pnp.test.ts` (known systems, a zero leading pivot, singular, wrong size), which reaches it through `ar/qr/planar-pnp`.
