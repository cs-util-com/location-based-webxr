# window-runs.ts

## Purpose

Packs the window grids of a city ([`window-layout.ts`](window-layout.ts.md)) into
three buffers that a worker transfers and
[`three/window-layer.ts`](../three/window-layer.ts.md) draws.

## Public API

- `buildWindows(input) -> CityWindows` - `wallFronts`, laid out and packed.
- `packWindows(fronts) -> CityWindows` - `places` (Int16, 6 per grid, cm),
  `looks` (Uint8, 12 per grid), `blocks` (Float32, 9 per block of 64 m).
- `RUN_PLACES`, `RUN_LOOKS`, `RUN_BYTES`, `BLOCK_VALUES`, `PLACES_PER_M`,
  `WINDOW_BLOCK_M` - the layout of the buffers.

No error modes. A grid of 320 m or more in one direction is left out, as 16 bits
do not hold it.

## Invariants

- 24 bytes per grid, however many windows it has.
- A grid lies 3 cm in front of its wall; its width vector, turned right, looks out.
- A block's sphere holds all of its grids.
- The same city gives the same bytes.

## Tests

`window-runs.test.ts`: every grid kept, in front of its wall and along it, the
spheres of the blocks, the same bytes twice, nothing for no fronts.

## Cost

Measured with one cell of a dense city (5,000 to 16,000 buildings): 55,000 to
91,000 grids, 1.4 to 2.3 MB, and 0.7 to 1.1 s on top of a build of 1.6 to 3.8 s
on a slow machine. Finding the walls and what covers them takes half of it.
