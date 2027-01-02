# `scripts/import-climate-grid.mjs`

## Purpose

Writes `src/region/climate-grid.ts` from the Koeppen-Geiger raster of the
Python package `kgcpy`, needed again only for a newer raster or a finer grid.

## Use

1. Download the wheel of `kgcpy` 1.1.8 from PyPI and unzip it.
2. `pnpm run import:climate-grid --png <folder>/kgcpy/kmz_int_reshape.png`
3. `pnpm run format`

It throws when the picture is not an 8-bit grey PNG without interlacing.

## Steps

- `readGreyPng(file)`: the pixels, 12,960 by 6,480, numbers 1 to 32.
- `majorityGrid(raster)`: the most common of nine climates on the land of each
  half-degree cell.
- `fillSea(grid)`: the sea takes the climate of the nearest land.
- `dropLoneCells(grid)`, twice: 926 of 259,200 cells change; 14 % less text.
- `packRuns(grid)`: each row as the fewest runs.

## Invariants & assumptions

- The order of `CODES_OF_CLASS` is that of `CLIMATES` in `climate.ts`.
- One degree instead of half would take about 4 KB and lose narrow coasts.

## Tests

`import-climate-grid.test.mjs`.
