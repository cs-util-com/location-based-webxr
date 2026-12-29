# `hash-noise.ts`

## Purpose

The framework's one integer-hash value noise: the GLSL chunk (no texture),
the CPU twins of its hash and of its periodic form, and the per-octave
anti-aliasing fade. The water polish (`atmosphere/water-polish.ts`) and the painted ground
(`ground-paint.ts`) compile it, and the open water
(`atmosphere/open-water-waves.ts`) its form with two values; their CPU checks use the twin. One copy, so a
fix reaches every shader and every check compares against what the GPU
draws.

## Public API

- `hashNoiseGlsl(prefix)`: GLSL `float <prefix>Hash(vec2 cell)` and
  `float <prefix>Noise(vec2 x)`, both in [-1, 1]. Needs GLSL ES 3.00
  (`uint`). Under the prefix `waterPolish` it is the water polish's chunk,
  held as a literal by `atmosphere/water-polish.noise-text.test.ts`.
- `hashNoise2Glsl(prefix)`: GLSL `vec2 <prefix>Noise2(vec2 x)`, two independent
  noises in [-1, 1] from the high and low 16 bits of the same four hashes; it
  stands alone, without the chunk above. Twin: `hashNoise2(x, y)`. For bending
  or scaling: its 65536 steps are too coarse for a height.
- `hashNoisePeriodicGlsl(prefix)`: GLSL
  `float <prefix>NoisePeriodic(vec2 x, float period)`, after the chunk
  above: the noise with every cell index wrapped into [0, period).
- `hashNoiseFadeGlsl(prefix)`: GLSL
  `float <prefix>OctaveFade(float footprint, float cell)`.
- `hashNoiseHash(ix, iy)`, `hashNoisePeriodic(x, y, periodCells)`: the CPU
  twins. The plain `<prefix>Noise` has no CPU twin: no CPU check uses it
  (the water's checks read the shader text). It equals the periodic form
  on [0, period - 1) in cell units, so a twin is one call away if one is
  needed.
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
- The periodic twin wraps each cell index with the framework's
  `positiveMod` (`../utils/positive-mod.ts`), which matches GLSL's `mod`
  for the integer indices it sees.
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
  spread; the two noises at lattice points, their independence and their GLSL;
  the periodic noise at lattice points and midpoints, its period
  and its wrap of negative cells; the fade's
  ends, monotony and defaults (equal to the clouds'); the GLSL names and
  literals; bad prefixes, periods and ratios refused.
- `atmosphere/water-polish.noise-text.test.ts`: the water polish compiles
  exactly the chunk text held there.
