# splat-file.ts

## Purpose

The live run's splats as a PLY file, for the view and the package.

## Public API

- `splatFile(values, frame) -> { ply, splats }`.

## Invariants & assumptions

- As in Splat.js's export, opacities carry the correction for thin splats and
  invisible ones are left out. With a `keepM`, so are those farther than that from
  every trained camera, as on the trainer page; `null` keeps the far background, and
  the picture then has no holes where the depth readings end.
- `values.sh` is changed in place: hand over an array of its own.

## Tests

`live-package.test.ts`, `splat-file.property.test.ts` (every splat left keeps its own
values and colour terms).
