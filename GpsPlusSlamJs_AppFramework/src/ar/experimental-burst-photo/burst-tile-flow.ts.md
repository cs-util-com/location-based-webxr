# burst-tile-flow.ts (EXPERIMENTAL)

## Purpose

Part of the experimental burst photo merge. A homography holds a plane
or a far scene; parallax, rolling shutter and lens breathing leave a
smooth local shift of a pixel or two that blurs the merge. This module
measures that residual per tile and interpolates it.

## Public API

- `FlowField` - `{ width, height, cols, rows, dx, dy, measured }`: the
  residual `d` per tile (row-major, reference pixels), such that the frame
  point for reference point p is `refToFrame(p + d(p))`. `measured` is 1
  where the tile's own estimate was kept, 0 where it was filled.
- `prepareFlowReference(luma)` - the reference with its coarse-stage blur,
  to share across the frames of a burst.
- `estimateTileFlow(reference, frame, refToFrame, { gain, offset }, options)`
  with one-channel luma images of one size; `reference` may be a prepared
  one. Options: `tileSize = 64`
  (tiles split the image evenly, `round(width / tileSize)` columns),
  `maxShift = 3` px, `minTexture = 8` (grey levels squared per pixel).
- `sampleFlow(field, x, y, out)` - the flow at reference point (x, y) into
  `out[0]`, `out[1]`: bilinear between tile centres, held constant beyond
  the outer centres.

## How it works

- Per tile, translational Lucas-Kanade with a local brightness offset:
  minimise `sum (frame(H(p + d)) - gain * ref(p) - offset)^2`. The
  Jacobian `gain * grad ref` is fixed per tile, so the 3 x 3 system is
  inverted once.
- Two stages: on Gaussian-blurred images (sigma 1.5) from zero, which
  widens the capture range to the maximum shift, then on the originals
  from the coarse result. The coarse stage stops at 0.05 px, as it only
  has to land in the fine stage's basin.
- A tile of more than 2048 pixels samples every second row and column
  (a 64 px tile uses about 1000 pixels).
- A tile is rejected when the smaller eigenvalue of its gradient
  structure tensor, read on its inner pixels (so a flat tile beside
  texture stays flat), is below `minTexture`, its fine stage does not
  converge to 0.005 px in 20 steps, its shift exceeds `maxShift`, or its
  RMS residual exceeds twice the median tile residual plus one grey level
  (a false match or a moving object).
- Rejected tiles take the mean of their filled 8-neighbours, ring by ring;
  with no tile measured the field is zero.

## Invariants & assumptions

- Pure; allocates one blurred copy of the frame per call, and of the
  reference unless it comes prepared.
- The field is smooth on the scale of a tile; a shift that changes within
  a tile is averaged.

## Tests

- `burst-tile-flow.test.ts` - a known smooth field of up to 2.5 px
  (`smoothShiftField` of `burst-test-texture.ts`)
  recovered to 0.1 px RMS between the outer tile centres, a flat tile
  rejected and filled from its neighbours, a tile moved by 6 px rejected,
  and the given homography and photometric fit used (no false shift from
  a gain of 1.3).
