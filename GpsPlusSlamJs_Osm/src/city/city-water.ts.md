# `city-water.ts`

## Purpose

Builds the exact water of the city, one mesh over all its map cells, and the
jets of its fountains: the building half of the water, called in an app's worker.
`OpenWaterView` (`gps-plus-slam-globe/city`) draws it. OsmDemo and the Tour Editor
both use it, so the same map gives the same water in both.

## Public API

- `buildCityWater({ features, ground, grid, window }): CityWater`
  - `features`: every feature once, of all cells that reach the painted ground;
  - `ground`: the frame, and the heights the fountains stand on;
  - `grid`: the levelled heights the ground is drawn from, undefined for flat;
  - `window`: the ground the map data covers (OsmDemo's painted ground, a
    delivery's `window`);
  - `pillars`: where the drawn bridges stand in the water, for the wakes.
  - Returns `{ surface, jets, box }` (`buildWaterSurface`, `fountainJets`). `box` is what it
    was built for, east and north metres in the frame: the surface is cut off there.
  - Throws a `RangeError` when the window lies wholly outside the heights;
    the caller reports it (`waterFailed` in OsmDemo's `city-builder.ts`, `ok: false`
    in the Globe package's `globe-city-worker-core.ts`).

## Invariants & assumptions

- **Where the paint ends the water ends**, and at 2400 m from the ground's
  middle, the reach of the fine heights. Farther out the paint is all one sees.
- All cells at once, not one by one: a river runs through several, and one mesh
  is one draw.

## Example

```ts
const { surface, jets, box } = buildCityWater({
  features,
  ground,
  grid,
  window,
});
```

## Tests

`city-water.test.ts` - both ends, the box it says, the jets within. When it is built: OsmDemo's
`city-builder.test.ts` ("the exact water") and the Globe package's
`globe-city-worker-core.test.ts`.
