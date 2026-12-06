# burst-metrics.ts (EXPERIMENTAL)

## Purpose

Part of the experimental burst photo merge. The two image quality metrics
the experiment reports against a known ground truth: PSNR and SSIM. Used
by the tests and the synthetic sweep, not by the merge itself.

## Public API

- `MetricOptions { peak?: number = 255, margin?: number = 0 }` - `margin`
  pixels at every edge are left out (registration and drizzle are least
  reliable there).
- `psnr(a, b, options)` - `10 log10(peak^2 / MSE)` over all channels;
  `Infinity` for identical images.
- `ssim(a, b, options)` - mean structural similarity with a Gaussian window
  (sigma 1.5), K1 = 0.01, K2 = 0.03, averaged over channels.
- Both throw `RangeError` for images of different shape or a margin that
  leaves no pixel.

## Invariants & assumptions

- Pure; inputs are not changed.
- SSIM follows Wang et al. 2004 with the Gaussian window; numbers are
  comparable between runs of this code, not to the last digit with other
  implementations.

## Tests

- `burst-metrics.test.ts` - identical images, a known constant error, the
  margin, SSIM falling with noise and with blur, the shape check.
- `burst-metrics.property.test.ts` - an image against itself scores
  Infinity and 1, and both scores are symmetric, on random images.
