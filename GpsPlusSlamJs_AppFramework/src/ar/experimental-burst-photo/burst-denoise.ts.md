# burst-denoise.ts (EXPERIMENTAL)

## Purpose

Part of the experimental burst photo work: the single-frame alternative
to the merge. It takes the sharpest frame of a burst, denoises it with a
bilateral filter whose range follows the frame's measured noise, applies
the unsharp mask the robust merge uses, and reports noise and edge width
against the untouched frame, so the burst lab can compare it with the
merge on one burst.

## Public API

- `bilateralFilter(img, spatialSigma, rangeSigma)` - a new image of the
  same size and channels. Each pixel becomes the mean of its neighbours
  within radius `max(1, ceil(2 spatialSigma))` (5 x 5 at sigma 1),
  weighted by a Gaussian of their distance (`spatialSigma`, px) times a
  Gaussian of their luma difference (`rangeSigma`, grey levels).
  - The weights come from the Rec. 601 luma (`luminance`), so every
    channel of a neighbour gets the same weight and colours do not shift.
  - Neighbours outside the image are left out, not clamped.
  - `RangeError` for a sigma that is not finite and positive.
- `bilateralRangeSigma(noiseSigma)` - `max(BILATERAL_RANGE_FLOOR,
BILATERAL_RANGE_PER_NOISE * noiseSigma)`; the floor for a noise that
  is not finite (NaN: no flat block to measure it on).
- `BILATERAL_RANGE_FLOOR` (4 grey levels), `BILATERAL_RANGE_PER_NOISE`
  (3), `BILATERAL_SPATIAL_SIGMA` (1 px).
- `denoiseSharpenSingle(frames, options)` returns
  `{ image, reference, noiseSigma, rangeSigma, spatialSigma, quality, timingsMs }`.
  - `frames`: `FloatImage[]`, one or three channels; only the sharpest
    (variance of the Laplacian, `selectBurstFrames`, the robust merge's
    choice of reference) is used, so frames may differ in size.
  - Options: `spatialSigma` (default 1), `rangeSigma` (default
    `bilateralRangeSigma` of the reference's `estimateNoiseSigma`),
    `sharpenAmount` and `sharpenSigma` (default `DEFAULT_UNSHARP`, 0.5
    and 1; amount 0 for none), `now` (the clock for the timings).
  - `quality`: `compareQuality` of the result against the reference on
    the reference's flat blocks and edge sites, plus
    `edgeWidthChangeUnsharpened` and `edgePairsUnsharpened`, the edge
    width change of the filtered frame before the mask (the filter's
    alone; NaN when no edge pairs up).
  - `timingsMs`: `select`, `denoise` (noise estimate and filter),
    `sharpen`, `report`, `total`.
  - `RangeError` for no frames, a sigma that is not finite and positive,
    or a negative or non-finite sharpen amount.

## Which value rests on which evidence

- Spatial sigma 1 px and a range sigma of about 4 grey levels, followed
  by the unsharp mask 0.5 at sigma 1: measured offline on two daylight
  phone bursts, whose noise reads about 0.8 to 0.9 grey levels. There
  this single-frame result did about as well as the robust merge by
  Tenengrad, 10-90 % edge width and noise. The floor of 4 is that value.
- The factor of 3 above the floor takes over only above about 1.33 grey
  levels of noise, and no measured burst reached that yet. It follows the usual rule for a bilateral range (a few times the noise):
  a neighbour that differs by noise alone keeps most of its weight,
  while a step several times the noise keeps little. On the daylight
  bursts it changes nothing (3 x 0.9 is below the floor); it matters for
  dark frames, whose noise is far higher. A measurement on a dark burst
  may replace it, or make the unsharp amount depend on the noise as well.
- The radius of 2 spatial sigma (5 x 5 at 1 px) matches the common
  choice of a 1.5 to 2 sigma window; the taps beyond it weigh under 2 %
  of the centre's.

## Invariants & assumptions

- Pure and synchronous; the input frames are not changed.
- The noise is the framework's full-band estimate on luma
  (`estimateNoiseSigma`), the same one the robust merge reports.
- Cost: one exponential per tap, 25 taps per pixel at sigma 1, about
  15 million for a 768 x 768 frame; far below the robust merge.

## Tests

- `burst-denoise.test.ts` - the filter cuts the noise of a flat area by
  more than 2, keeps a 100 grey level step within a grey level where a
  Gaussian blur moves it by tens, weights colour channels alike (channel
  ratios hold), returns a constant image unchanged without touching its
  input, and refuses bad sigmas; the range sigma holds the floor on
  quiet frames, grows 3x with the noise above it and falls back to the
  floor for NaN; `denoiseSharpenSingle` takes the sharpest frame, cuts
  its noise and narrows its edges, equals the filter followed by the
  shared unsharp mask, takes a caller's range sigma, times each stage
  and refuses bad input.
