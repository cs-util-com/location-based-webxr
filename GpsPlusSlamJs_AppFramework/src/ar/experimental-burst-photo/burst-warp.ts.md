# burst-warp.ts (EXPERIMENTAL)

## Purpose

Part of the experimental burst photo merge. Resamples a burst frame onto
the reference grid at 1x for the direct per-pixel merge. A bilinear
resample blurs a half-pixel-shifted edge by about a fifth (20 % wider
10-90 % rise after a warp forward and back); lanczos3 keeps it within 3 %.

## Public API

- `lanczos3(x)` - the kernel `sinc(x) sinc(x / 3)`, 0 for |x| >= 3.
- `PointMap` - `(x, y, out) => void`, writes the frame point for the
  reference point (x, y) into `out[0]`, `out[1]`.
- `warpBand(frame, map, width, y0, y1)` - rows `y0` to `y1` (exclusive) of
  a `width`-wide reference grid as `{ image, valid }`; any channel count.
- `sampleLanczos3(img, x, y, channel = 0)` - one sample at a continuous
  point, same convention; for sparse reads such as edge profiles.
- `warpByHomography(frame, refToFrame)` - the whole frame through a
  homography, on a grid of its own size.

## How it works

- Pixel centres at `i + 0.5`. Each output pixel asks `map` for its frame
  point and sums the 6 x 6 taps around it, weights from a 1024-steps-per-
  unit table (the nearest entry, 1/1024 px steps, far below what the
  kernel resolves) and normalised to sum 1.
- Taps beyond the border repeat the edge pixel. A point outside
  `[0, width] x [0, height]` is marked invalid; its value is still written
  from the clamped taps so a caller that ignores `valid` sees no garbage.
- The outer half pixel (between the image edge and the first pixel
  centre) counts as present: there the clamped taps give a slightly
  extrapolated value. A mask narrowed to the pixel centres would drop
  every frame's border row and column and cost the robust merge about a
  tenth of its noise reduction at the borders of a small lab image.

## Invariants & assumptions

- Pure; allocates only the output band.
- Cost: 36 taps per channel per pixel, so a band lets the merge bound its
  memory to a few rows of every frame.
- Lanczos3 rings slightly at steps and has about 0.2 % interpolation error
  on smooth content; both lie below a camera's noise.

## Tests

- `burst-warp.test.ts` - the kernel's zeros and a mid value, an edge
  warped forward and back by a half-pixel shift and a small roll (10-90 %
  width within 3 %), placement on a smooth image, invalid samples outside
  the frame, a band equal to the same rows of the whole warp, and the
  validity mask's edge (a point in the outer half pixel present, one
  beyond it absent).
- `burst-warp.property.test.ts` - over random homographies, a constant
  image of one to four channels warps to the same constant at every
  output pixel (the kernel weights sum to 1, the clamped taps included).
