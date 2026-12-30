# `src/mesh/area-tiles.ts`

## Purpose

A scored area as its single H3 tiles, draped on the ground. Every point knows
how far it is from the area's edge and from its tile's edge, so one draw call
shows an outline and the tiles inside (`three/area-object.ts`).

## Public API

- `buildAreaTiles(area, ground) -> AreaTiles`: six triangles per hexagon around
  its middle. Never throws for the cells of a region. No cells give an empty
  mesh, and a height that is not finite counts as 0.
  - `area` (`TiledArea`): `cells` and `outline` of a `Region`. Structural, so
    any set of H3 cells with its outline (`cellsToMultiPolygon`) can be drawn.
  - `ground` (`CityGround`): the frame, and the ground's height when there is
    one.
- `AreaTiles`: `positions` (x east, y up, -z north, metres), `edges` (two
  numbers per point: metres to the area's edge, metres to its tile's edge),
  `indices`, `triangleCount`. Plain typed arrays, freshly allocated: a worker
  can transfer all three.
- `AREA_RIM_REACH_M = 14`: farther inside than this, a point reads 14.

## Invariants & assumptions

- **No colour here.** The score's colour belongs to the caller's scale, which a
  2D map can share.
- **Tiles, not the outline's triangles.** Those have points on the edge only,
  so nothing inside knows its distance to it, and a long one cuts through a
  hill. Every point here lies on the ground at its own place.
- **Neighbours share their corners** (0.01 m apart at most): about three points
  per tile in place of seven, and a third of the height samples.
- **An inner tile edge between two points of the rim gets a point in its
  middle.** Both its ends are 0 m from the rim, so without that point it would
  be drawn as outline where an area is one tile wide.
- `outline` has to be the outline of `cells`; this is not checked. Holes stay
  open because no cell is there, and their edge is an edge of the area.
- A normal is not stored: the areas are drawn unlit.

## Examples

```ts
const tiles = buildAreaTiles(region, cityGround(frame, field));
scene.add(areaObject(tiles, 0x4caf50));
```

## Tests

`area-tiles.test.ts`: both distances at a tile's middle and beyond the reach,
no outline across a narrow place, shared corners, holes and separate parts, the
ground's height at every point, heights that are not finite, triangles that
face up, and an area without tiles.

`area-tiles.property.test.ts`: for random connected sets of cells anywhere on
the globe, the distance to the edge equals the one found by trying every
segment, the triangles cover exactly the cells' area, and every index, value
and winding is sound.
