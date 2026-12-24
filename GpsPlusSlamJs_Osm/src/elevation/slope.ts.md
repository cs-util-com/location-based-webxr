# slope.ts

## Purpose

- Says how steep the ground is at a position, in percent: the rise over 30 m
  around it, which is two small cells to each side.
- The heights come from **one** fixed source, the AWS terrain tiles at zoom 13.
  The picture of the ground may let two sources race and swap to the better one
  later. Here that would make the same place steep on one phone and flat on
  another.
- The heights lie about 12 m apart at 50 degrees of latitude and 19 m at the
  equator, and much of the data behind them is about 30 m coarse. So this finds
  hillsides, not steps, walls or kerbs.

## Public API

- `createSlopeSource({ decodePng, fetchImpl?, requestTimeoutMs?, maxCachedTiles? }): SlopeSource`
  - `decodePng` is `browserPngDecoder()` in a browser; a Node caller brings its
    own.
  - The address and the zoom cannot be chosen, not even by an object that
    carries them.
- `SlopeSource.slopesAt(positions, signal?)`: one percentage per position, in
  the same order.
  - `undefined` where a height is missing: a tile that failed, timed out, could
    not be read or is not 256 x 256 pixels. Never 0 for "not known".
  - It rejects only when `signal` aborts.
- `SlopeSource.attribution`: has to be shown where the heights are used.

## Invariants & assumptions

- The result depends on the position alone, not on what was loaded before.
  `TerrariumProvider` reads the next height tile at a rim only when that one is
  there. So a point within half a pixel of a rim asks for the pixels around it
  too, and is not known when the next tile is missing.
- That half pixel is one of the source's tiles, 256 pixels wide. An image of
  another size comes from somewhere else (a proxy, a broken decoder): it has
  other heights, and at 128 pixels a point a whole pixel from the rim would need
  the next tile too. So it counts as missing.
- The slope is the length of the rise to the east and the rise to the north
  together, so the way a hill faces does not matter. A dip or a hilltop narrower
  than 30 m can read as flat.
- The number is not rounded here. Whoever compares it rounds to whole percent
  first, as the allocation does.

## Examples

```ts
const slopes = createSlopeSource({ decodePng: browserPngDecoder() });
const [percent] = await slopes.slopesAt([{ lat: 50, lng: 8 }]);
if (percent === undefined) waitForHeights();
```

## Tests

- `slope.test.ts`: hills of a known slope in three directions, flat ground,
  missing heights, all four rims and corners of a height tile and 180 degrees,
  tiles of another size, the fixed source, one request per tile.
