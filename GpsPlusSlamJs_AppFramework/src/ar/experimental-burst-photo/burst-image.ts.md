# burst-image.ts (EXPERIMENTAL)

## Purpose

Part of the experimental burst photo merge (see
`GpsPlusSlamJs_AppFramework/docs/2026-12-06-0637-experimental-burst-photo-merge-plan.md`). The float
image type the merge works on and the few image operations it needs:
conversion from and to RGBA, bilinear sampling, bicubic upscaling, crop,
Gaussian blur and unsharp mask. Experimental: the API may change or go
away with the experiment.

## Public API

- `FloatImage { width, height, channels, data: Float32Array }` - row-major,
  interleaved channels, values on the 0-255 scale (not clamped).
- `RgbaPixels { width, height, data }` - what a canvas or a GPU readback
  gives.
- `createFloatImage(w, h, channels = 1)` - zero-filled; `RangeError` for a
  size that is not a positive integer or a channel count outside 1..4.
- `rgbaToFloatImage(rgba, 'luma' | 'rgb')` - Rec. 601 luma or the three
  colour channels; alpha is dropped; `RangeError` for a buffer shorter than
  `width * height * 4`.
- `luminance(img)` - Rec. 601 luma of an image with three or more channels,
  the first channel of one with fewer.
- `floatImageToRgba(img)` - rounded and clamped to 0-255, alpha 255; one or
  two channels show as gray.
- `sampleBilinear(img, x, y, channel = 0)` - pixel `i` has its centre at
  `i + 0.5`; outside the image the edge pixel is repeated.
- `resizeBicubic(img, scale)` - integer upscale, Keys kernel (a = -0.5);
  output pixel `u` samples the input at `(u + 0.5) / scale`.
- `cropImage(img, x0, y0, w, h)` - a copy; `RangeError` outside the image.
- `gaussianBlur(img, sigma)` - separable, edges clamped; `sigma <= 0`
  returns a copy. A positive sigma so small that `2 sigma^2` underflows
  (1e-200) gives a one-tap kernel, so the image comes back unchanged
  rather than NaN.
- `unsharpMask(img, amount, sigma = 1)` - `img + amount * (img - blur)`;
  `amount = 0` returns a copy.
- `DEFAULT_UNSHARP` (`{ amount: 0.5, sigma: 1 }`) - the unsharp mask the
  robust merge and the single-frame denoise share, so the two lab
  choices sharpen alike. It narrows a blurred synthetic edge by about
  15 %; after the merge or the bilateral filter it gave daylight phone
  bursts narrower edges than their best single frame (measured offline
  on two daylight bursts).

## Invariants & assumptions

- Pure: every function returns a new image and leaves its input alone.
- Float32 storage: enough for 8-bit sources and averages of a few dozen
  frames.

## Tests

- `burst-image.test.ts` - conversions, the bilinear pixel-centre convention
  and edge clamp, bicubic exactness on a linear ramp, crop, unsharp mask
  invariants, a blur at a vanishing sigma, the error cases.
