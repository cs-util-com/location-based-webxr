# variants.js

## Purpose

The catalog of tree shape variants the comparison page shows (A, "A wide",
B to G) and
what each costs the forest renderer's near crowns, next to today's (A).

## Public API

- `NEAR_M` (400): the near crown radius the costs are counted for, in metres: the renderer's ring on a phone that cannot hold its wide one.
- `DETAIL_M` (120): the close-up detail ring's radius in metres.
- `DEFAULT_DENSITY_PER_HA` (60): the forest tiles' default trees a hectare.
- `VARIANTS`: `{ id, name, note, needle, broad }` each, where `needle` and
  `broad` list `{ shape, untilM }` rings from the eye outward, the last one
  ending at `NEAR_M`:
  - A today's fir and broadleaf;
  - "A wide": today's meshes with wider fir crowns in the data, an optional
    `needleWidthM` of `[6.5, 11]` metres in place of today's 4.5-7 m, about
    1:2 on average against 13-22 m tall (each tree draws its width and
    height apart, as the tile data does); a data change, so its cost is A's;
  - B blunt fir, C tiered fir, D leaning fir (broadleaf as today);
  - E cluster crown, F faceted crown (fir as today);
  - G close-up detail: four-skirt firs and five-lump crowns within
    `DETAIL_M`, C and E beyond.
- `leafCost(rings, densityPerHa, trianglesOf = shapeTriangles)`:
  `{ closeTriangles, perHa, nearRing, vertexWorkPerTree }` for one leaf form,
  `closeTriangles` from the first (innermost) ring; `trianglesOf` maps a
  shape name to its triangles a tree. Throws a `RangeError` for a density
  that is not above 0 and a `TypeError` for an empty `rings`.
- `variantCost(variant, densityPerHa = 60)`: `{ needle, broad }` costs.
- `shapeTriangles(shape)`: a shape's triangles a tree; throws a `RangeError`
  for an unknown shape.

## Invariants

- `nearRing` counts a near disc full of that forest: each ring's area times
  the density times its shape's triangles.
- `vertexWorkPerTree` counts three vertices a triangle for every ring's
  shape, because the renderer collapses an undrawn instance in the vertex
  shader instead of skipping it.

## Examples

```js
import { VARIANTS, variantCost } from "./variants.js";

variantCost(VARIANTS[0], 60).needle; // { closeTriangles: 14, perHa: 840, ... }
```

## Tests

`GpsPlusSlamJs_TourViewer/src/forest-tree-shapes.test.ts`: the variant list
and its leaf forms, "A wide" as A's meshes with wider fir data, today's fir
at 14 a tree and 840 a hectare, the close-up variant's close triangles and
vertex work over both rings, and the refused zero density and empty rings.
