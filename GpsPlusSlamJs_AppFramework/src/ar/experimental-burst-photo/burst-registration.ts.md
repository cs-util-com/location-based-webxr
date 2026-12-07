# burst-registration.ts (EXPERIMENTAL)

## Purpose

Part of the experimental burst photo merge. Places one burst frame on the
reference frame to a small fraction of a pixel, which is what the drizzle
merge needs to gain detail instead of blurring.

## Public API

- `phaseCorrelate(fixed, moving): { dx, dy, peak, bins }` - shift `d` with
  `moving(x) = fixed(x + d)` between two equal one-channel power-of-two
  windows. `peak` is the correlation peak normalised by the number of
  frequency `bins` used: near 1 for a clean match, about `3.5 / sqrt(bins)`
  for unrelated images.
- `registerFrame(reference, frame, seed | null, options)` with the options
  `windowSize = 256` (finite and at least 8, else `RangeError`),
  `minPeak = 6 / sqrt(bins)` and `lkIterations = 10` returns
  `{ transform, method, peak, gain }`, `transform` mapping the frame to the
  reference. `method` is `image` (registered), `seed` (weak peak, the seed
  kept) or `none` (weak peak, no seed: the identity).
- `exposureGain(reference, frame, frameToRef, windowSize = 256)` - the
  reference mean over the warped frame mean on the centre window; 1 when
  a mean is not positive or the ratio leaves [0.5, 2] (a failed frame,
  whose gain would saturate the merge). Refuses a window that is not
  finite or below 8 with a `RangeError`, as `registerFrame` does.

## How it works

- The frame is resampled onto the reference's centre window through the
  seed, so only the seed's error is left to find.
- Phase correlation: mean removed, Hann window, the cross power spectrum
  whitened and limited to 0.7 of the Nyquist radius, inverse FFT, argmax
  with a parabolic sub-pixel fit. The peak of `conj(A) B` sits at `-d`.
- Two reasons it needs more than one pass, both found on synthetic data:
  - Bins beyond the band hold the same window leakage in both frames;
    whitened, they vote for zero shift. Camera frames have little content
    there (the image signal processor low-passes them), so they are left
    out.
  - The fixed window still biases one pass towards zero, by a fifth of the
    shift or more. Up to three more passes resample the moving window back
    by the shift found so far and add the residual.
- Lucas-Kanade then refines the translation on the full-resolution window
  (gradients of the reference, the frame scaled by its exposure gain, a
  brightness offset solved alongside), keeping the coarse result if it is
  singular or runs more than 2 px off.
- The rotation comes from the seed only. A burst lasts a fraction of a
  second and the pose gives roll to a small fraction of a degree.

## Invariants & assumptions

- Pure; allocates per call (a few FFT buffers of the window size).
- The window is the largest power of two that fits both the request and
  the image, centred. On an image under 8 px it is smaller than 8; the
  exposure gain is then still computed through the requested window size,
  so such an image registers instead of throwing.
- Cost: four FFT passes plus up to ten LK passes over the window per frame;
  about 0.1 s per frame at 256 in Node on a laptop.

## Tests

- `burst-registration.test.ts` - the sign convention, sub-pixel accuracy,
  the peak of unrelated images against the threshold, refinement of a
  rough seed to 0.05 px, a shift beyond half the window (lost without the
  seed, found with it), the weak-peak fallbacks, the exposure gain, 4 x 4 images.
