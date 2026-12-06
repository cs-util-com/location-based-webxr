# burst-drizzle.ts (EXPERIMENTAL)

## Purpose

Part of the experimental burst photo merge. The merge step: drizzle
(variable-pixel linear reconstruction, Fruchter and Hook 2002) puts every
pixel of every registered frame onto a grid `scale` times finer as a small
square drop and averages the drops by overlap area. With sub-pixel shifts
between frames the drops sample the fine grid at different points, which
is where detail beyond one frame can come from; at `scale = 1` it is a
registered average that removes noise.

## Public API

- `drizzle(inputs, { width, height, scale, pixfrac, fill? })` returns
  `{ image, weights }`.
  - `inputs`: `{ image, transform, weight = 1, gain = 1 }[]`, `transform`
    mapping the frame to the reference.
  - `scale`: an integer 1..8. `pixfrac`: the drop edge as a share of an
    input pixel, in (0, 1].
  - `fill`: an output-size image for output pixels no drop reached
    (otherwise 0); the pipeline passes the bicubic upscale of the
    reference.
  - `weights`: the summed drop weight per output pixel.
- `RangeError` for no input, scale or pixfrac out of range, a size or
  channel mismatch, a non-finite transform, weight or gain, a negative
  weight, or a fill of the wrong size.

## Invariants & assumptions

- The drop is axis-aligned even for a rotated frame; the rotations in a
  burst are well under a degree, so the corner error is far below a pixel.
- A smaller `pixfrac` gives sharper results but more holes; with few frames
  and a `scale` of 2 it should stay above about 0.5.
- Pure; one Float64 accumulator of the output size.

## Tests

- `burst-drizzle.test.ts` - a lone frame unchanged, four quarter-pixel
  frames recovering a 2x grid exactly, holes taking the fill, weight and
  gain, the error cases.
- `burst-drizzle.property.test.ts` - identity drops keep their full area
  and a flat scene stays flat, over random sizes, scales and drop sizes.
