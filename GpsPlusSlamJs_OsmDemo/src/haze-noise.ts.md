# `haze-noise.ts`

## Purpose

The noise that the fog banks of the mixed hazes follow (`haze-looks.ts`), as a
texture that repeats. It is the sky's own cloud noise, which the page has made
already, spread evenly.

## Public API

- `createHazeNoise() -> THREE.DataTexture`: 256 x 256, red only, repeating, with
  mipmaps. The caller disposes it.
- `evenlySpread(values) -> Uint8Array`: each value's place among all of them, 0 to
  255; the given array stays as it is. An empty one gives an empty one.

## Invariants and assumptions

- **A threshold is a share.** Every value is as frequent as any other, so "over
  0.6" is true of four tenths of the texture. The shader adds two lookups, which
  brings the sum nearer to the middle: there a cover is close to the share of
  the land, not equal to it.
- The sky holds the same array (`cloudNoise` caches it), so it is copied, never
  changed.

## Tests

`haze-noise.test.ts`: the share below a threshold; order kept, input unchanged.
