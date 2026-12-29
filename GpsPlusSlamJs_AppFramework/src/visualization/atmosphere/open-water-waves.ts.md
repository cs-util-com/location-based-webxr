# `open-water-waves.ts`

## Purpose

The waves, the wind and the foam of a map's open water, from a fountain's basin
to the sea: numbers, GLSL and the TypeScript twins the tests check. The material
that draws them is `open-water-surface.ts`.

## Why it is built this way

Six fixed sine waves (`water-surface-material.ts`) looked striped on a river.
Three causes, each shown by leaving out the rest:

- **Two waves are left far away.** From about 300 m on only the 21 m and the 16 m
  wave are longer than a few pixels. These two alone draw the same cloth of
  stripes; without them the far water is plain. Any set of a few fixed waves ends
  like this, whatever its directions.
- **Each wave faded by its own direction.** A wave that runs across the view keeps
  its length in pixels up to the horizon, while its neighbours are gone: a fan of
  lines. With one fade for all directions the fan is gone.
- **The place never changed a wave.** Best fit of 500 m of the slopes onto a
  shifted copy: 0.96 with pixels of 0 and 1 m, 1.00 with 2 and 3 m. Here: 0.08 to
  0.13 at two places.

So a slow noise bends the phase of each wave by a share of its own, the short
waves ride on the long ones, all fade by the longer side of a pixel, and what
faded comes back as roughness.

## Public API

- `OPEN_WATER`: every constant. `long` and `short`: four waves each (direction,
  length, steepness, phase, bend). Lengths are those of the open sea.
- `openWaterGlsl()`: the fragment shader's
  `OpenWater openWaterAt(vec2 p, float t, float strength, float footprint)`, with
  `slope`, `lost` (variance), `bend` (the noise), `relief` (the slope with the
  short waves at half), `crest` and `lace` (foam).
- `openWaterWindGlsl()`: the vertex shader's
  `float waterWindAt(vec2 ground, float t)`.
- `openWaterSlope(x, z, t, size?, footprintM?)`, `openWaterWind(x, z, t)`,
  `openWaterLost(footprintM, size?)`: the twins. `openWaterLostExact`: the sum
  that `openWaterLost` is a curve through. `OPEN_WATER_VARIANCE`: of all slopes.

Nothing here throws; a `size` of 0 gives values that are not finite.

## Invariants & assumptions

- **Sizes stay honest.** Water of size `s` has the same waves `s` times as long, in
  the rhythm of deep water of that length, and calmer.
- **The wind is per vertex:** triangles have to be smaller than its patches
  (170 m). A larger one only blurs them.
- The foam has no twin: it is judged by eye.
- No two waves of neighbouring length cross at a right angle: from above such a pair
  looks woven.
- `lostHalfM` fits the waves and their fade; a test holds it within an eighth.
- Time is never rebased: after a day the shortest waves of a pond step by about
  0.1 radian.

## Cost

About 200 simple operations a pixel, counted by hand, against 126 for the six
waves; no texture. The noise is some 75 of them. On a software renderer the whole
material took between 4 % less and 12 % more time than with six waves (three
runs, 5 % more on average). Not measured on a phone.

## Example

```ts
const [slopeX, slopeZ] = openWaterSlope(12, -40, seconds, 0.45, 0.3);
```

## Tests

`open-water-waves.test.ts` - no repeat over 500 m at four pixel sizes and two
places, and that the measure catches six fixed waves; level on average; size; the
fade; the lost variance; the wind; every wave's constants in the shader.
