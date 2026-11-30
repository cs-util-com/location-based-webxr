# clahe.ts

## Purpose

Contrast-limited adaptive histogram equalisation (CLAHE) of an 8-bit grey image: per tile a clipped histogram and its map `255 * (cdf - cdfMin) / (N - cdfMin)`, per pixel the bilinear blend of the nearest tile maps with positions taken from pixel and tile centres. It differs slightly from OpenCV's `createCLAHE(2, (8, 8))` (another map and clip redistribution), so its output is not byte-equal to OpenCV's. It is the low-light front end of the engine SIFT arms (`engine-sift-arms.ts`): the grey frame is equalised per tile before SIFT runs on it.

## Public API

- `ClaheSpec { tiles, clipLimit }`: tiles per axis, and the clip as a multiple of a tile's mean bin count (`Infinity` clips nothing).
- `CLAHE_T8C2` (`{ tiles: 8, clipLimit: 2 }`): the setting the engine arms use.
- `claheName(spec)`: the short name, `t8c2`.
- `claheGrey(grey, width, height, spec)`: a new `Uint8Array` of the same size. Per tile: a 256-bin histogram, clipped at `clipLimit x count / 256` with the excess spread evenly over all bins (one pass), and its equalising map (the cumulative count from the first used bin, scaled to 0-255). Per pixel: the bilinear blend of the four nearest tile centres' maps, clamped at the border tiles, rounded to a whole grey level.

## Invariants and defensive measures

- Throws `RangeError` for a size that is not a pair of positive integers, a buffer that is not `width x height` long, fewer than one tile, a fractional tile count or a clip below 1.
- The input is never changed.
- An axis shorter than `tiles` pixels gets one tile per pixel on that axis: an empty tile has no histogram, and its identity map would put a tile pattern into a uniform frame (found by the uniform property).
- A tile with one used grey level (or none) maps every value to itself, so a uniform frame comes out uniform.
- Pure function, no DOM; runs in the measuring worker.

## Example

```ts
const eq = claheGrey(toGrayBytes(frame), frame.width, frame.height, CLAHE_T8C2);
```

## Tests

- `clahe.test.ts`: identity on a ramp with a flat histogram (one tile, no clip), plain global equalisation of `[10, 10, 20, 30]` to `[0, 0, 128, 255]`, the bilinear blend on 8x2 with tiles 2 (a pixel between tile centres is the distance-weighted mix of both maps, a border pixel takes its own tile's map), a dark frame spread wider, a tighter clip stretching less, the input untouched, more tiles than pixels, every `RangeError`, and `claheName`.
- `clahe.property.test.ts`: any image and setting gives a same-size image in 0..255; uniform in gives uniform out; on a random image, neighbours with equal input values never differ by more than the tile-seam bound `255 * (tiles / width + tiles / height) + 1`; with one tile and any finite clip in [1, 40] the output keeps the input's grey order.
