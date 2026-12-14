# tree-shapes.js

## Purpose

Low-poly crown shapes for the instanced forests, as variants to compare on a
phone: today's fir and broadleaf as the reference, three less pointy firs, two
broadleaf crowns and two close-up detail crowns. Every builder returns a crown
in the forest renderer's unit contract, so the chosen one can move into the
library beside `crownHull` (osm-h3 `three/crown-hull.ts`) with type
annotations added and nothing else changed.

## Public API

- `revolvedCrown(sides, rings, { jitter, lean, seed })`: a closed crown of
  revolution from a pole at y 0 to a pole at y 1 through `rings` of
  `[y, radius]`; 2 x sides x rings triangles. With no jitter and no lean it is
  `crownHull(sides, rings)` point for point. It does not refit its points: it
  expects ring heights rising inside 0..1, every ring's
  `radius * (1 + jitter) + Math.abs(lean) * y` at most 0.5 and
  `Math.abs(lean)` at most 0.5 for the top pole (`lean: 0.1` on today's fir
  already reaches 0.503). Throws a `RangeError` for an empty `rings`.
- `tieredCrown(sides, tiers, { jitter, droop, seed })`: stacked closed cones
  (`{ y, r, top, under }` a tier), 2 x sides triangles a tier, fitted to the
  unit box; expects at least one tier.
- `lumpyCrown(lumps, { jitter, seed })`: overlapping 20-triangle balls
  (`{ c, r }` a ball), fitted to the unit box; expects at least one lump.
- Shapes, each `(options?: { seed }) => BufferGeometry`:
  - `referenceFir` (14 triangles), `referenceBroadleaf` (64): today's crowns;
  - `bluntFir` (56), `tieredFir` (42), `leaningFir` (36): firs;
  - `clusterCrown` (60), `facetedCrown` (36): broadleaf crowns;
  - `detailFir` (72), `detailCrown` (100): the close-up detail crowns.
- `TREE_SHAPES`: every shape by name with its `leaf` form, `triangles` a
  tree, the `width` range of its widest point (1 is the full unit width) and
  its `build` function.

## Invariants

These hold for every shape in `TREE_SHAPES`, and for the general builders
only with input as stated above.

- Non-indexed `BufferGeometry` with `position`, flat `normal` and a grey
  `color` shade of `0.86 + 0.18 * y`, which the tree's tone multiplies.
- Foot at y 0, top at y 1, every point within 0.5 of the y axis.
- Closed (every edge shared by two triangles) and wound outward.
- No triangle of zero area.
- The same seed gives the same crown; a jittered shape changes with the seed.
- Imports only `three`.

## Examples

```js
import { TREE_SHAPES, tieredFir } from "./tree-shapes.js";

const crown = tieredFir({ seed: 1 }); // one shared crown for every fir
const cost = TREE_SHAPES.tieredFir.triangles; // 42
```

## Tests

- `GpsPlusSlamJs_TourViewer/src/forest-tree-shapes.test.ts`: per shape the
  triangle count, no degenerate triangle, the unit box and width range over
  three seeds, determinism for a seed, closed and outward winding, flat
  normals and the shade range; and that `referenceFir` is the library's
  needle crown.
- `GpsPlusSlamJs_TourViewer/src/forest-tree-shapes.property.test.ts`: for
  every seeded shape over 200 random seeds, the unit box, the width range, no
  degenerate triangle, every edge used twice and a positive signed volume.
