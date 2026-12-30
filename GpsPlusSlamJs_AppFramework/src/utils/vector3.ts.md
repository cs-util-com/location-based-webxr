# vector3.ts

## Purpose

Small vector maths on plain `[x, y, z]` tuples in double precision, for code that needs neither three.js nor gl-matrix.

## Public API

- `sub`, `dot`, `cross`, `lengthOf`, `addScaled(a, b, k = 1)` (`a + k * b`), `unitOf`, `meanOf(points)`.
- `toDeg`, `toRad`, `angleBetweenDeg(a, b)`: the angle between two directions of any length.

The distance between two points is `distance` in [`spacing`](spacing.ts.md).

## Invariants & assumptions

- Pure; nothing is checked. `unitOf` of a vector without length and `meanOf` of no points give NaN, which callers test for once at the end.
- `angleBetweenDeg` uses an arc tangent, because an arc cosine has no digits left for angles below about 1e-6 degrees.

## Example

```ts
angleBetweenDeg([1, 0, 0], [0, 2, 0]); // 90
```

## Tests

`vector3.test.ts`.
