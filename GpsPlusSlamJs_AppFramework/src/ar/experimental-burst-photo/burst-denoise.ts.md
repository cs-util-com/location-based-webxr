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
  - `RangeError` for a sigma that is not finite and positive, or a
    spatial sigma above 8 px: the taps per pixel grow with its square
    (33 x 33 at 8), so a larger value would hold the page for minutes.
- `BILATERAL_RANGE_SIGMA` (1.5 grey levels), `BILATERAL_SPATIAL_SIGMA`
  (1 px): the defaults of `denoiseSharpenSingle`.
- `denoiseSharpenSingle(frames, options)` returns
  `{ image, reference, noiseSigma, rangeSigma, spatialSigma, quality, timingsMs }`.
  - `frames`: `FloatImage[]`, one or three channels; only the sharpest
    (variance of the Laplacian, `selectBurstFrames`, the robust merge's
    choice of reference) is used, so frames may differ in size.
  - Options: `spatialSigma` (default 1, at most 8), `rangeSigma` (default 1.5,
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
    a spatial sigma above 8 px, or a negative or non-finite sharpen
    amount.

## Which value rests on which evidence

- Range sigma 1.5 grey levels, fixed for every noise level (a
  provisional default), spatial sigma 1 px, then the unsharp mask 0.5 at
  sigma 1: measured offline with this filter on three phone bursts, one
  in a dark scene, by Tenengrad and noise in several image regions of
  each. The value was chosen on the same bursts it was checked on.
  - Every judged region passed: noise at most 0.92 times the best
    frame's, about +26 to 28 % Tenengrad. The thinnest margin is a
    textured patch of the dark burst.
  - It replaces a range of 4, which flattened fine texture in the dark
    scene, losing about half the sharpness on a textured patch.
  - Only the range sigma was varied. The spatial sigma (1 px) and the
    unsharp mask (amount 0.5, sigma 1) were held fixed around it, not
    swept, so the range of 1.5 is known to hold at those two values only;
    another spatial sigma or mask strength needs the range measured
    again.
- Why fixed and not a multiple of the measured noise: the data does not
  separate a fixed 1.25 to 1.5 from about 1.1 to 1.25 times the noise,
  and a fixed value is one parameter and less code, and does not depend
  on a noise estimate that can differ by about 30 % between two
  measurements of the same frames.
- What would reverse it: a scene noisier than about 1.5 grey levels,
  where a range of 1.5 starts to leave more noise than the best frame.
- The radius of 2 spatial sigma (5 x 5 at 1 px) matches the common
  choice of a 1.5 to 2 sigma window. At 1 px the taps beyond it weigh
  under 2 % of the centre's; at a larger sigma, `ceil(2 sigma)` leaves
  out taps of up to `exp(-2)`, about 14 %.

## Invariants & assumptions

- Pure and synchronous; the input frames are not changed.
- The centre tap's distance weight and an equal luma's range weight are
  exactly 1, so a sigma whose square underflows still keeps each pixel
  (the output is finite for every accepted sigma).
- The noise is the framework's full-band estimate on luma
  (`estimateNoiseSigma`), the same one the robust merge reports.
- Cost: one exponential per tap, 25 taps per pixel at sigma 1, about
  15 million for a 768 x 768 frame; far below the robust merge.
  `denoiseSharpenSingle` on one 768 x 768 three-channel frame took about
  0.55 to 0.6 s in Node 22 on a 4-core cloud container, 0.4 s of it the
  filter (four runs; a phone is likely slower).

## Tests

- `burst-denoise.test.ts` - the filter cuts the noise of a flat area by
  more than 2, keeps a 100 grey level step within a grey level where a
  Gaussian blur moves it by tens, weights colour channels alike (channel
  ratios hold), takes its weights from the luma and not the first
  channel (two colours of equal red and far apart in luma stay apart),
  reaches exactly `max(1, ceil(2 sigma))` px (at sigma 0.3, 1 and 2.5),
  returns a constant image unchanged without touching its
  input, keeps every pixel for sigmas whose square underflows, and
  refuses bad sigmas and a spatial sigma above 8 px; `denoiseSharpenSingle` takes the
  sharpest frame, cuts its noise and narrows its edges, filters with a
  range sigma of 1.5 on a quiet and a noisy frame alike, equals the filter followed by the
  shared unsharp mask, takes a caller's range sigma, times each stage
  and refuses bad input (a spatial sigma above 8 px included).
- `burst-denoise.property.test.ts` - on images of 1 to 9 px a side, one
  or three channels, and sigmas from 1e-200 to 4: a constant image comes
  back unchanged, the output is finite and within the input's range, and
  the input is not touched.
