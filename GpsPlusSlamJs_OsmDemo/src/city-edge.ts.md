# `city-edge.ts`

## Purpose

Where the drawn city ends, as a map of 96 by 96 cells around it: how far a place
lies beyond the loaded map cells. `city-surroundings.ts` gives it to the fog.

## Public API

- `cityEdgeMap(parts) -> CityEdgeMap | undefined`: the map for the drawn cells,
  undefined without one. A part (`EdgePart`) is a cell's outline in the scene (x
  east, z south, metres).
  - `centre`, `halfM`: the square it lies over, the cells' bounds and 1500 m.
  - `data`: metres beyond the edge per map cell, the smallest z first; 0 in a loaded
    cell. Its size is the fog's (`FOG_EDGE_CELLS`), so a map cell is about 100 to
    200 m wide. The distance is smooth: filtered linearly it is good to a few
    metres away from a corner.

## Invariants and assumptions

- **The edge is the loaded cells', not the last house's:** a cell is complete, so
  a field in it is a field.
- **What it costs:** 1 to 4 ms for 1 to 37 cells on a 2.1 GHz server core. It is made in one
  go each time the drawn cells change. The cell nearest to the place before is
  measured first, and a cell whose circle lies further away is passed over.
- Every number comes from the page's own build, so nothing is validated.

## Tests

`city-edge.test.ts`: 0 in the cells and between two of them, the distance
outside; the same distances as measuring every side; no cell, no map. `city-edge.property.test.ts`: for any cells, a map over
all of them, 0 inside each, and only distances in it.
