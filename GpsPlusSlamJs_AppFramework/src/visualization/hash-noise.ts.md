# `hash-noise.ts`

## Purpose

The framework's one integer-hash value noise: the GLSL chunk (no texture),
its CPU twin, a periodic form, and the per-octave anti-aliasing fade. The
water polish (`atmosphere/water-polish.ts`) and the painted ground
(`ground-paint.ts`) compile it; their CPU checks use the twin. One copy, so a
fix reaches every shader and every check compares against what the GPU
draws.

## Public API

- `hashNoiseGlsl(prefix)`: GLSL `float <prefix>Hash(vec2 cell)` and
  `float <prefix>Noise(vec2 x)`, both in [-1, 1]. Needs GLSL ES 3.00
  (`uint`). The water polish's prefix `waterPolish` reproduces its original
  chunk byte for byte.
- `hashNoisePeriodicGlsl(prefix)`: GLSL
  `float <prefix>NoisePeriodic(vec2 x, float period)`, after the chunk
  above: the noise with every cell index wrapped into [0, period).
- `hashNoiseFadeGlsl(prefix)`: GLSL
  `float <prefix>OctaveFade(float footprint, float cell)`.
- `hashNoiseHash(ix, iy)`, `hashNoise(x, y)`,
  `hashNoisePeriodic(x, y, periodCells)`: the CPU twins.
- `octaveFade(footprintM, cellM, startRatio?, endRatio?)`: 1 up to
  `startRatio` cells of footprint, 0 from `endRatio`, a smoothstep between.
- `HASH_NOISE_FADE`: `{ startRatio: 0.5, endRatio: 4 }`, the live clouds'
  swept rule.

## Invariants & assumptions

- The twin's hash equals the GPU's `uint` arithmetic exactly (`Math.imul`
  and `>>> 0`); a test checks it against a BigInt oracle.
- Cells down to -65536 hash correctly (the `+ 65536` before the unsigned
  conversion). Below that the hash still returns a value in [-1, 1], but the
  GPU and the twin may disagree; the periodic form never goes there.
- The noise's gradient is at most 3 per cell along each axis (the
  smoothstep weight's slope 1.5 times a corner difference of at most 2).
  The painted ground's property tests use this bound.
- The periodic form is periodic only when `period` is a whole number of
  cells; a power of two keeps GLSL's `mod` exact.
- A prefix must be a GLSL identifier that does not start with `gl_`
  (RangeError otherwise).
- The fade constants equal `CLOUD_LIVE_NOISE.aaStartRatio` and
  `aaEndRatio`, held by a test; the cloud noises keep their own copies for
  now (`../../docs/2026-12-12-1834-shared-hash-noise-clouds-followup.md`).

## Examples

```ts
const glsl = [
  hashNoiseGlsl('groundPaint'),
  hashNoisePeriodicGlsl('groundPaint'),
  hashNoiseFadeGlsl('groundPaint'),
].join('\n');
const v = hashNoisePeriodic(x / 4, y / 4, 8192 / 4); // CPU twin
```

## Tests

- `hash-noise.test.ts`: the hash against a BigInt oracle, its range and
  spread; the noise at lattice points and midpoints; the periodic form's
  period and its equality with the plain noise inside one period; the fade's
  ends, monotony and defaults (equal to the clouds'); the GLSL names and
  literals; bad prefixes, periods and ratios refused.
- `atmosphere/water-polish.noise-text.test.ts`: the water polish still
  compiles the original chunk text.
