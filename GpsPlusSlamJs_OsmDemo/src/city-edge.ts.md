# `city-edge.ts`

## Purpose

Where the drawn city ends, as a map of 96 x 96 cells around it: how far a place
lies beyond the loaded map cells, and whether the houses reach the edge there, so
that the land beyond would be a town too. `city-surroundings.ts` draws the low
haze and the far town by it.

## Public API

- `cityEdgeMap(parts) -> CityEdgeMap | undefined`: the map for the drawn cells,
  undefined without one. `parts` are `EdgePart`s: the cell's outline in the scene
  (x east, z south, metres), its houses' corners as they were built, and the
  shift they are drawn with.
  - `centre`, `halfM`: the square it lies over, the cells' bounds and 1500 m.
  - `data`: two values per cell, the smallest z first: metres beyond the edge
    (0 in a loaded cell) and the town share, 0 to 1.
- `EDGE_MAP_CELLS`: 96, so a cell is about 100 to 200 m wide. The distance is
  smooth, so filtered linearly it is good to a few metres away from a corner.

## Invariants and assumptions

- **The edge is the loaded cells', not the last house's:** a cell is complete, so
  a field in it is a field.
- **The town share** counts 50 m squares with a house corner among the loaded
  ones within 400 m of the nearest edge point: under 15 % is no town, from 50 %
  on a whole one. A village's edge therefore keeps its fields. The two bounds
  were set by eye on the pictures of three cities.
- One corner in eight is read; a house has more, so none is missed often.
- Every number comes from the page's own build, so nothing is validated.

## Tests

`city-edge.test.ts`: 0 in the cells and between two of them, the distance
outside; a town only on the side where houses reach the edge; the shift; no
cell, no map. `city-edge.property.test.ts`: for any cells, a map over all of them,
0 inside each, and only distances and shares in it.
