# variants.js

## Purpose

The catalog of tree shape variants the comparison page shows (A to G) and
what each costs the forest renderer's near crowns, next to today's (A).

## Public API

- `NEAR_M` (400): the renderer's near crown radius in metres.
- `DETAIL_M` (120): the close-up detail ring's radius in metres.
- `DEFAULT_DENSITY_PER_HA` (60): the forest tiles' default trees a hectare.
- `VARIANTS`: `{ id, name, note, needle, broad }` each, where `needle` and
  `broad` list `{ shape, untilM }` rings from the eye outward, the last one
  ending at `NEAR_M`:
  - A today's fir and broadleaf;
  - B blunt fir, C tiered fir, D leaning fir (broadleaf as today);
  - E cluster crown, F faceted crown (fir as today);
  - G close-up detail: four-skirt firs and five-lump crowns within
    `DETAIL_M`, C and E beyond.
- `leafCost(rings, densityPerHa)`: `{ closeTriangles, perHa, nearRing,
  vertexWorkPerTree }` for one leaf form; throws a `RangeError` for a
  density that is not above 0.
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

`GpsPlusSlamJs_TourViewer/src/forest-tree-shapes.test.ts`: the A to G list
and its leaf forms, today's fir at 14 a tree and 840 a hectare, the close-up
variant's vertex work over both rings, and the refused zero density.
