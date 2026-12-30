# `area-tiles.ts`

**Purpose:** a game area as its single tiles, for the looks of `areas=`. Built
in the worker, only when a look is asked for.

**Public API**

- `buildAreaTiles(area, ground, shape?, goodOf?)` gives `{ mesh, field, own }`. `area`
  holds the H3 cells and the outline of a `Region`. Six triangles per tile,
  and two per edge of the outline for a wall (`shape.wallM`); 16 per tile when
  each is a low plate with sides (`shape.plateM`). Never throws; no cells give an
  empty mesh.
- `field` holds four numbers per vertex: metres to the area's edge (at most
  `RIM_REACH_M`), metres to the tile's edge, height in the wall (0 to 1),
  metres from the tile's middle.
- `own` holds three: 1 and -1 by turns at the tile's corners (0 at its middle,
  so along an edge its size tells how near a corner is), `goodOf(cell)` (1
  without it), and a number from 0 to 1 that is the tile's own.

**Invariants**

- Every point lies on the ground's height at its own place, so an area follows
  a slope, which the outline's long triangles do not.
- A tile's edge inside the area whose two ends lie on the outline gets a point
  in its middle, or it would be drawn as outline (an area one tile wide).
- Heights that are not finite count as 0.

**Tests:** `area-tiles.test.ts`.
