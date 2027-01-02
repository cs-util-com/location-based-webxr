# `region/climate-grid.ts`

## Purpose

The climates of the Earth, 720 by 360 cells in about 11 KB of text.
**Generated, do not edit:** `pnpm run import:climate-grid --png <raster>`.

## Public API

- `CLIMATE_RUNS`: the runs, one letter each, row after row from the north.
- `CLIMATE_LETTERS`: the letters in their order. The first
  `CLIMATE_ABOVE_LENGTHS.length` repeat that many cells of the row above; then
  follow, climate after climate, `CLIMATE_CLASS_LENGTHS.length` letters for runs
  of that climate.
- `CLIMATE_CELLS_PER_DEGREE`: 2.

Read it through `climate.ts`, which unpacks it.

## Invariants & assumptions

- No run crosses the end of a row; the runs fill the grid exactly.
- Derived from the raster in `kgcpy` (BSD 3-Clause). The licence asks for its
  text in every copy: `THIRD-PARTY-NOTICES.txt` of this package holds it, and
  the site build serves that file with every page that bundles the grid.

## Examples

```ts
climateAt({ lat: 1.35, lng: 103.82 }); // through climate.ts
```

## Tests

`climate.test.ts` compares places with their known climate, which a shifted row
would fail; `scripts/import-climate-grid.test.mjs` covers the steps of the
import.
