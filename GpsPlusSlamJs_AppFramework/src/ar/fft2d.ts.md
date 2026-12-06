# fft2d.ts

## Purpose

The one radix-2 FFT of the framework: the frequency-domain blur metric
(`highFrequencyEnergyRatio` in `image-quality.ts`) and the phase correlation
of the experimental burst merge (`experimental-burst-photo/burst-registration.ts`)
both use it.

## Public API

- `largestPow2AtMost(n): number` - the largest power of two not above `n`;
  `1` for any finite `n` below 2 (also `0` and negative). Throws a
  `RangeError` for `NaN` and the infinities: `Infinity` would never end
  the doubling loop.
- `fftInPlace(re, im)` - forward 1D FFT, sign `e^(-2 pi i k n / N)`,
  unscaled, in place on two `Float64Array`s of one power-of-two length.
- `fft2dInPlace(re, im, pw, ph)` - forward 2D FFT of a row-major `pw x ph`
  buffer (rows, then columns).
- `ifft2dInPlace(re, im, pw, ph)` - the inverse, scaled by `1 / (pw * ph)`,
  so it undoes `fft2dInPlace`.

## Invariants & assumptions

- Lengths are NOT validated: `pw`, `ph` and the 1D length must be powers of
  two and the buffers at least `pw * ph` long. Every caller sizes its crop
  with `largestPow2AtMost`, so the check would only cost time in the inner
  loop of a per-frame metric. A non-power-of-two length gives a wrong
  spectrum, not an exception.
- Pure apart from the in-place buffers; allocates one column scratch pair
  per 2D call.

## Examples

```ts
const re = new Float64Array(64 * 64); // fill with pixel values
const im = new Float64Array(64 * 64);
fft2dInPlace(re, im, 64, 64);
ifft2dInPlace(re, im, 64, 64); // re holds the pixels again
```

## Tests

- `fft2d.test.ts` - bin placement of a cosine, the forward phase ramp of a
  delayed impulse, the 2D round trip and the DC sum, `largestPow2AtMost`.
- `image-quality.test.ts` and `image-quality.property.test.ts` cover the
  blur metric built on it.
