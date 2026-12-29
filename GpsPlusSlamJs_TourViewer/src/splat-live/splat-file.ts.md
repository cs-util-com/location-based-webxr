# splat-file.ts

## Purpose

The live run's splats as a PLY file, for the view and the package, and back from it.

## Public API

- `splatFile(values, frame) -> { ply, splats }`.
- `splatValues(ply, { f, cameras, dilate }) -> SplatValues` - the way back, for a run that
  goes on. Throws for a file that is no splat file or holds no splat.

## Invariants & assumptions

- As in Splat.js's export, opacities carry the correction for thin splats and
  invisible ones are left out. With a `keepM`, so are those farther than that from
  every trained camera, as on the trainer page; `null` keeps the far background, and
  the picture then has no holes where the depth readings end.
- On the way back the correction is taken out of the opacities again, so the frame must
  be the one the file was written with. A splat with a number that is not finite is left
  out: one of them spreads over the picture in a few steps.
- What the file loses: the invisible splats, and colours nearer to black or white than a
  millionth.
- `values.sh` is changed in place: hand over an array of its own.

## Tests

`live-package.test.ts`, `splat-file.property.test.ts` (every splat left keeps its own
values and colour terms; there and back).
