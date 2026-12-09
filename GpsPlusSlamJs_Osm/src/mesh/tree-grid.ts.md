# `mesh/tree-grid.ts`

## Purpose

The one copy of where invented trees may stand: the global wood grid, the
orchard grid, the spacing along a tree row, the leaf-type rules and the road
and building exclusions. Read by `cosmetic-trees.ts` (one build window) and
`forest-tiles.ts` (one map tile), so both plant a wood's trees in the same
places.

## Public API

- `cosmeticTreeSource(feature)`: `wood` (`landuse=forest`, `natural=wood`),
  `orchard` (`landuse=orchard`), `tree_row` (`natural=tree_row`), or
  undefined (nodes never are). Type `CosmeticTreeSource`.
- `ROW_MAPPED_TREE_CLEAR_M` (4): a row tree is dropped this close to a mapped
  `natural=tree`; `nearMappedTree(mapped, at)` is that test, measured in a
  frame anchored at `at`.
- `TreeSpot { at, key, cell }`: one candidate; `key` is the source's feature
  key plus its cell (stable per tree), `cell` the grid cell.
- `woodGridSpots(rings, key, densityPerM2, taken)`: one candidate per cell of
  the global grid over the rings' box, skipping `taken` cells.
- `orchardGridSpots(rings, clipped, key, spacingM)`: the orchard's grid;
  `clipped` only bounds the loop.
- `treeRowSpots(geometry, key, spacingM)`: every `spacingM` along each line,
  half a step in; yields every spot (the caller keeps what it owns).
- `resolvedLeafClass(source, cls, key)`: a mixed wood picks needle (hash below
  0.5) or broad per tree; an orchard of unknown type is broadleaved; anything
  else keeps its class.
- `planarRings(rings)`, `insideByParity(point, rings)`, `polygonsOf(geometry)`:
  the point-in-area test (crossing parity over every ring, so a hole is
  outside) and the polygons of an area geometry.
- `treeExclusion(features, frame, window, rings, { roadMarginM, maxReachM? })`
  returns `(at: LatLng) => boolean`, true inside one of `rings` (ENU in
  `frame`) or within a road's `roadWidthM / 2 + roadMarginM` (capped at
  `maxReachM`, default unbounded) of any `isRoad` way among `features`.

## Invariants & assumptions

- **The wood grid is global**, in latitude and longitude: a row is
  `step / ENU_METRES_PER_DEG_LAT` degrees tall (`step = 1 / sqrt(density)`
  metres), a cell in row j `step / (ENU_METRES_PER_DEG_LNG_EQUATOR *
cos(row centre))` degrees wide, the tree at 0.15 + 0.7 times a hash of the
  cell along each axis. No frame, window or tile moves a tree.
- **Orchards and rows take their own frame** from their own first vertex (the
  unclipped outer ring's for an orchard, rows along its longest edge, jitter
  plus or minus 8 % of the spacing), for the same reason.
- **Road and mapped-tree distances are measured in a frame anchored at the
  tree**, not in
  `frame`: an equirectangular frame fixes its east scale at its origin, so two
  frames a kilometre apart disagree on a distance by about 0.02 %, and a tree
  at the clearance would stand in one tile's build and not in a neighbour's.
  Ring containment needs no such care (lat/lng to any frame is affine).
- **Buckets**: 16 m cells of `frame`, only what touches `window`, with 1 m of
  slack so the tree-anchored test never misses a bucket. Ring bounds come from
  a loop, never `Math.min(...xs)` (a long ring exceeds the argument limit).

## Examples

```ts
const blocked = treeExclusion(features, frame, window, buildingRings, {
  roadMarginM: 1,
  maxReachM: 20,
});
const planar = planarRings(rings);
for (const spot of woodGridSpots(rings, "way/1", 0.006, new Set())) {
  // The grid covers the rings' box; keep what lies inside the wood.
  if (
    insideByParity({ x: spot.at.lng, y: spot.at.lat }, planar) &&
    !blocked(spot.at)
  )
    plant(spot);
}
```

## Tests

`tree-grid.test.ts`: a tree a tenth of a millimetre either side of the road
clearance and of the mapped-tree clearance gets the same verdict from a near
frame and a frame 5 km north (both fail when measured in the caller's frame).
Otherwise through its two callers: `cosmetic-trees.test.ts`,
`cosmetic-trees.property.test.ts`, `forest-tiles.test.ts`,
`forest-tiles.property.test.ts`, and the site tests
`testdata/sites/site-cosmetic-trees.test.ts` (counts unchanged by the move)
and `testdata/sites/site-forest-tiles.test.ts` (both callers give identical
counts at one density, which shows the rules are shared).
