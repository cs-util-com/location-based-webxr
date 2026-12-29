# `water-noise.ts`

## Purpose

The two noise pictures the open water is made of (`open-water-surface.ts`), worked
out once at the start, so that no picture has to be loaded.

## Public API

- `WATER_NOISE_SIZE` - 256, the pixels along one side.
- `waterSlopePixels()` - RGBA bytes: the slopes of one rough surface in R and G, of
  another, unrelated one in B and A. 127.5 is level.
- `waterPlacePixels()` - RG bytes about 127.5: slow noise for the wind (R) and the
  clock of the lives (G).

No parameters, no error modes.

## Invariants & assumptions

- **Both close at their edges**, for each octave has a whole number of cells.
- Crests are narrow, hollows wide, and there are about twice as many cells along x
  (the wind) as along y: crests lie across the wind.
- The same bytes on every device: a fixed seed, no `Math.random`.
- About 60 ms for both on a server CPU.

## Example

```ts
const slopes = new THREE.DataTexture(waterSlopePixels(), 256, 256);
```

## Tests

`water-noise.test.ts` - the edges, a level mean, the range, two unrelated surfaces,
the same every time.
