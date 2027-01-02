# `noise.ts`

## Purpose

The one picture all natural ground is made from: four patterns in its four
channels, 256 by 256 pixels.

## Public API

- `groundNoisePixels()` - the RGBA bytes: R broad clouds, G finer ones, B the
  distance to the nearest stone, A a mat of blades.
- `groundNoiseTexture()` - a texture of them, repeating, with small pictures.
  The pixels are made once a page; the caller frees the texture.
- `GROUND_NOISE_SIZE`.

## Invariants & assumptions

- **Even**: each value from 0 to 255 covers the same area in each channel, so
  "over 0.8" is a fifth of the ground, and far away all go over into 0.5.
- Closed at its edges, and the same on every device (a fixed seed).

## Tests

`noise.test.ts`: even, closed, the same every time.
