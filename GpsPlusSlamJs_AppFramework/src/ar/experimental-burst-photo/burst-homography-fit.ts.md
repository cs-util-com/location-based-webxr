# burst-homography-fit.ts (EXPERIMENTAL)

## Purpose

Part of the experimental burst photo merge. Registers one burst frame on
the reference with a full homography, so the roll and the perspective of
a hand-held burst come from the image and not from the pose. Translation
plus the pose roll left up to several pixels of error at the corners of a
real burst; this fit places them to a tenth of a pixel on synthetic data.

## Public API

- `fitHomography(reference, frame, options)` with one-channel luma images
  of one size (else `RangeError`) returns
  `{ refToFrame, gain, offset, method, residualSigma }`:
  - `refToFrame` maps a reference pixel to a frame pixel.
  - The frame is about `gain * reference + offset`.
  - `method` is `image` (fitted) or `seed` (no texture, or a wild result:
    the seed kept, gain 1, offset 0).
  - `residualSigma` is the robust standard deviation of the last residual.
- Options: `seed` (the pose's guess, identity when absent),
  `minLevelSize = 48` (coarsest pyramid edge), `homographyFromSize = 128`
  (levels with a shorter edge fit an affine map only).

## How it works

- A 2 x 2 box pyramid of both images, halved while the shorter edge stays
  at least `minLevelSize`. All levels share normalised coordinates (centre
  at 0, half the longer edge at 1), so the map carries between levels
  unchanged.
- On the coarsest level the frame is warped through the seed and phase
  correlation finds the shift left; a weak peak keeps the seed. This lets
  a seed several pixels off still start in the fit's basin.
- Each level runs inverse-compositional Lucas-Kanade: the steepest
  descent images `gain * grad T * dW/dp`, plus `T` and `1` for the gain and
  offset, solved jointly by Cholesky. Capped-influence weights (k = 1.345 robust
  sigmas, sigma from the median absolute residual) let a moving patch
  drop out. Coarse levels fit an affine map, finer ones the full
  homography. The finest level stops when the update moves no corner by
  0.002 pixels, coarser ones at 0.01 level pixels (the next level refines
  what they leave). A level samples every k-th row and column so it uses
  about 70 000 pixels (every third at 768 px).
- The bilinear sampling inside the fit damps fine contrast, which biases
  the gain low by about 0.7 %. So once the geometry is final, gain and
  offset are fitted again, with capped-influence weights, on the
  half-size level: the frame warped with lanczos3 and both sides blurred
  by sigma 2 full-size pixels (a bilinear warp there would still leave
  the gain 0.5 % low).
- A gain outside [0.25, 4], a non-finite map or a corner more than a
  quarter of the shorter edge from the seed returns the seed.

## Invariants & assumptions

- Pure; allocates the pyramids and per-level buffers per call.
- A level without an interior pixel (width or height under 3) has no
  samples, so its fit is skipped rather than its buffers sized negative.
- Luma on the 0-255 scale (the weight floor and the stop test assume it).
- The scene is close to a plane or far away; parallax that a homography
  cannot hold is left to the tile flow.

## Tests

- `burst-homography-fit.test.ts` - a known homography with noise within
  0.1 px at the corners, gain 1.2 and offset 5 recovered with it, an
  occluding patch that does not drag the fit, a seed 12 px off and no seed
  at all, a flat image that keeps the seed, and the shape refusal.
