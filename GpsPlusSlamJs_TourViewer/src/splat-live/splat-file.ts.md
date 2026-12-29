# splat-file.ts

## Purpose

The live run's splats as a PLY file, for the view and the package.

## Public API

- `splatFile(values, frame) -> { ply, splats }`.

## Invariants & assumptions

- As in Splat.js's export, opacities carry the correction for thin splats and
  invisible ones are left out; as on the trainer page, so are those farther than
  `keepM` from every trained camera.
- `values.sh` is changed in place: hand over an array of its own.

## Tests

`live-package.test.ts`.
