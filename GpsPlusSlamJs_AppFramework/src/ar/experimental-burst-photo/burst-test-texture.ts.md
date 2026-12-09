# burst-test-texture.ts (EXPERIMENTAL, test only)

## Purpose

Test helper of the experimental burst photo merge: a smooth analytic
texture with an exact value at every continuous point, so registration
and merge tests know the ground truth without a raster. Imported only by
tests.

## Public API

- `renderTexture(width, height, toScene, { noiseSigma, rng, phaseShift })` -
  pixel centre `p` shows the texture at `applyTransform(toScene, p, centre)`,
  plus Gaussian noise from `rng` (`RangeError` for noise without one).
- `renderTextureMapped(width, height, toScene, options)` - the same for
  any point map `toScene(x, y) => [sx, sy]` (a homography, a smooth local
  shift field); `renderTexture` is this with a `BurstTransform`.
  - The texture is about 0-255: 128 plus 96 waves in spread directions,
    0.05 to 1.4 radians per pixel (below 0.25 cycles per pixel, so point
    sampling does not alias), amplitude falling with frequency.
- `renderDiscScene(width, height, toScene, { edgeSigma = 1, noiseSigma, rng })` -
  a gentle ramp with five discs of different contrast, their edges a
  step blurred by `edgeSigma` (an exact erf profile), laid out for 256 px
  and scaled with the width. Large flat areas and known edges: the scene
  the noise and edge-width report needs, which the wave texture (no flat
  area) cannot give.
- `smoothShiftField(x, y)` - a smooth local shift of up to about 2.5 px,
  `[dx, dy]` at a pixel point, for the tile flow and the pipeline's flow
  test. Over one 256 px frame it is close to affine; evaluated at
  doubled coordinates it bends by half a period, which no homography
  absorbs.
- Repeatable noise comes from the framework's `utils/mulberry32`.

## Invariants & assumptions

- The spectrum must stay broadband: a texture of a few pure tones makes
  phase correlation ill-posed (window leakage dominates the whitened
  spectrum), which no real scene does.
