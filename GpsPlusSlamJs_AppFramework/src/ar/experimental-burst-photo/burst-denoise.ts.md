# burst-denoise.ts (EXPERIMENTAL)

## Purpose

Part of the experimental burst photo work: the single-frame alternative
to the merge. It takes the sharpest frame of a burst, denoises it with a
bilateral filter of a fixed narrow range (1.5 grey levels), applies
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
- `BILATERAL_RANGE_SIGMA` (1.5 grey levels), `BILATERAL_SPATIAL_SIGMA`
  (1 px): the defaults of `denoiseSharpenSingle`.
- `denoiseSharpenSingle(frames, options)` returns
  `{ image, reference, noiseSigma, rangeSigma, spatialSigma, quality, timingsMs }`.
  - `frames`: `FloatImage[]`, one or three channels; only the sharpest
    (variance of the Laplacian, `selectBurstFrames`, the robust merge's
    choice of reference) is used, so frames may differ in size.
  - Options: `spatialSigma` (default 1), `rangeSigma` (default 1.5,
    whatever the measured noise),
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

- Range sigma 1.5 grey levels is PROVISIONAL. It was measured offline
  with a different bilateral (guided by the channel mean, window not
  truncated); this filter guides by luma and truncates its window, so
  the value has yet to be re-measured on it, and may end up fixed at
  another value or scaled with the measured noise. It is one constant,
  `BILATERAL_RANGE_SIGMA`, so the final value is a one-line change.
- With that other bilateral, range sigma 1.5 grey levels, spatial sigma
  1 px, then the unsharp mask 0.5 at sigma 1, measured on three phone
  bursts, two in daylight and one in a dark scene, by Tenengrad, 10-90 %
  edge width and noise in several image regions of each: 1.5 passed
  every region of all three bursts.
  - The dark window is narrow: 1.25 sits at the noise limit (too little
    denoise) and 1.75 already lost texture in a corner.
  - A range of 4 did as well as the merge in daylight but flattened the
    dark scene's texture (a textured corner lost about half its
    Tenengrad).
- The range is not scaled with the measured noise. Of `k x noise`, only
  k = 1 held on every burst, and the noise the phone reports on its
  frames differs from the offline estimate on the same burst, so a
  scale tied to it would not carry over (again with the other filter).
- The radius of 2 spatial sigma (5 x 5 at 1 px) matches the common
  choice of a 1.5 to 2 sigma window; the taps beyond it weigh under 2 %
  of the centre's.

## Invariants & assumptions

- Pure and synchronous; the input frames are not changed.
- The centre tap's distance weight and an equal luma's range weight are
  exactly 1, so a sigma whose square underflows still keeps each pixel
  (the output is finite for every accepted sigma).
- The noise is the framework's full-band estimate on luma
  (`estimateNoiseSigma`), the same one the robust merge reports.
- Cost: one exponential per tap, 25 taps per pixel at sigma 1, about
  15 million for a 768 x 768 frame; far below the robust merge.

## Tests

- `burst-denoise.test.ts` - the filter cuts the noise of a flat area by
  more than 2, keeps a 100 grey level step within a grey level where a
  Gaussian blur moves it by tens, weights colour channels alike (channel
  ratios hold), returns a constant image unchanged without touching its
  input, keeps every pixel for sigmas whose square underflows, and
  refuses bad sigmas; `denoiseSharpenSingle` takes the
  sharpest frame, cuts its noise and narrows its edges, filters with a
  range sigma of 1.5 on a quiet and a noisy frame alike, equals the filter followed by the
  shared unsharp mask, takes a caller's range sigma, times each stage
  and refuses bad input.
- `burst-denoise.property.test.ts` - on images of 1 to 9 px a side, one
  or three channels, and sigmas from 1e-200 to 4: a constant image comes
  back unchanged, the output is finite and within the input's range, and
  the input is not touched.
