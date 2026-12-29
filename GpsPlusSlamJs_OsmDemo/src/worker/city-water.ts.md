# `worker/city-water.ts`

## Purpose

Builds the exact water of the city, one mesh over all its map cells, and the
jets of its fountains, for `open-water.ts` to draw.

## Public API

- `buildCityWater({ features, ground, grid, window }): CityWater`
  - `features`: every feature once, of all cells that reach the painted ground;
  - `ground`: the frame, and the heights the fountains stand on;
  - `grid`: the levelled heights the ground is drawn from, undefined for flat;
  - `window`: the painted ground;
  - `pillars`: where the drawn bridges stand in the water, for the wakes.
  - Returns `{ surface, jets }` (`buildWaterSurface`, `fountainJets`).
  - Throws a `RangeError` when the window lies wholly outside the heights;
    `city-builder.ts` reports it as `waterFailed`.

## Invariants & assumptions

- **Where the paint ends the water ends**, and at 2400 m from the ground's
  middle, the reach of the fine heights. Farther out the paint is all one sees.
- All cells at once, not one by one: a river runs through several, and one mesh
  is one draw.

## Example

```ts
const { surface, jets } = buildCityWater({ features, ground, grid, window });
```

## Tests

`city-water.test.ts` - both ends, the jets within. `city-builder.test.ts` ("the
exact water") - when it is built.
