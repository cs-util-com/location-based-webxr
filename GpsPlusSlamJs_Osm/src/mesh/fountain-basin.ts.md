# fountain-basin.ts

## Purpose

The basin of a fountain mapped as an area (`amenity=fountain` on a way or a
multipolygon): a stone rim along the outline and a water surface inside. A
fountain mapped as a node is a POI model instead (`poi-models.ts`).

## Public API

- `fountainBasin(rings, { heightM, thicknessM }, groundAt) -> FountainBasin | undefined` -
  `{ mesh, water }`; `water` is the vertex ranges of the water surfaces, which
  `buildCity` paints in the scheme's water colour through the same path as a
  roof. Undefined when no ring encloses an area.
- `basinWaterLevelM(ring, heightM, groundAt)` - the level of that water, for what
  stands in it (`fountain-jets.ts`, `water-surface.ts`).
- `FOUNTAIN_FREEBOARD_M` (0.15) - water below the top of the rim.

## Invariants & assumptions

- The rim runs along `barrierCentrelines` at the size `resolveBarrier` gives, so
  the drawn rim and the indexed obstacle agree.
- One level per ring: the highest ground under it plus the rim height. The rim
  reaches down to the lowest ground.
- Inner rings are not read: an island is drawn as water.
- **Where a jet goes**: `fountain-jets.ts`.
- Part of the buildings mesh: no draw call of its own.

## Example

```ts
const basin = fountainBasin([ring], { heightM: 0.6, thicknessM: 0.4 }, () => 0);
```

## Tests

`fountain-basin.test.ts` - water inside and below the rim, level on a slope,
nothing for a line; `city.test.ts` - the water takes the water colour.

`fountain-basin.property.test.ts`: for any ring on any slope the water is level,
over all of its ground and below the rim.
