# burst-test-texture.ts (EXPERIMENTAL, test only)

## Purpose

Test helper of the experimental burst photo merge: a smooth analytic
texture with an exact value at every continuous point, so registration
and merge tests know the ground truth without a raster. Imported only by
tests.

## Public API

- `textureAt(x, y, phaseShift = 0)` - about 0-255: 128 plus 96 waves in
  spread directions, 0.05 to 1.4 radians per pixel (below 0.25 cycles per
  pixel, so point sampling does not alias), amplitude falling with
  frequency.
- `renderTexture(width, height, toScene, { noiseSigma, rng, phaseShift })` -
  pixel centre `p` shows the texture at `applyTransform(toScene, p, centre)`,
  plus Gaussian noise from `rng`.
- `seededRandom(seed)` - mulberry32, for repeatable tests.

## Invariants & assumptions

- The spectrum must stay broadband: an early version with eight pure tones
  made phase correlation ill-posed (window leakage dominated the whitened
  spectrum), which no real scene does.
