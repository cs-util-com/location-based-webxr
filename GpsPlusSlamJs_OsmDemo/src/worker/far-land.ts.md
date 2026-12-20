# `worker/far-land.ts`

## Purpose

The land from the city's ground (5568 m) out to 19,968 m: reads its heights and
decides which of it is sea.

## Public API

- `FAR_LAND`: how far it goes on, and a height every 192 m.
- `readFarLand(provider, frame, ground, signal?, ring?)`: the mesh
  ([`far-land-mesh.ts`](./far-land-mesh.ts.md)), or `undefined` when there is
  nothing to draw.

## Invariants & assumptions

- **Whole or not at all.** One missing height, a failed tile, or ground that
  ends short of 5568 m gives `undefined`, and the page keeps its view.
- **The heights come from zoom 9** (`FAR_LAND_DEM_ZOOM` in `dem-provider.ts`):
  two to six tiles at middle latitudes, about 0.5 MB (fewer near the equator,
  up to nine in the far north), through the same tile cache as the ground's.
- **The sea is read from the heights.** The tiles give open sea as 0 m and
  harbours or tidal rivers as down to -2 m, so -2.5 to 0.25 m counts as sea.
  - Where more than 2 % of the land lies lower than that, the country lies below
    its sea, and only exactly 0 m is sea.
  - A post is sea only with five of its eight neighbours alike, so a marsh or a
    dock makes no speck. The posts of the ground's own edge go by their height
    alone: a lone one there wets a corner of one square at most.
  - A river above sea level and a lake are drawn as land.
- **Inside the city's ground nothing changes.** Open sea there is drawn as land,
  since the map data has no area for it; from high above, the ring's sea then
  begins at the square's edge.
- Other values: 384 m between heights needs a quarter of the triangles and was
  not needed, since no frame cost could be measured at 192 m.

## Examples

```ts
const land = await readFarLand(provider, enuFrameAt(origin), grid, signal);
if (land === undefined) return; // today's view
```

## Tests

`far-land.test.ts` reads made-up heights: the inner edge has every height of the
ground's edge, the area is covered once without a hole, a missing height gives
nothing, a ground that ends early gives nothing, and the sea's rules.
