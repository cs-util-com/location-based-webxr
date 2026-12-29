# `built-up-ground.ts`

## Purpose

Which ground is built up, from the buildings alone: the share of a square
around each point that footprints cover, against one threshold. The ground
tint (`ground-tint.ts`, `builtUpGround`) uses it to paint a city block with no
mapped land use as town while open country with none stays the neutral.

## Public API

Internal to the library (not exported from its index).

- `BUILT_UP_CELL_M` (8), `BUILT_UP_REACH_M` (60), `BUILT_UP_MIN_SHARE` (0.1),
  `DENSE_TOWN_MIN_SHARE` (0.3).
- `coveredShares(covered, width, height, reach) -> Float32Array`: per cell the
  share of covered cells in the square of `reach` cells to every side, cut to
  the raster. `covered` is 0/1, row-major.
- `builtShares(covered, cells) -> BuiltShares`: those at `BUILT_UP_REACH_M`.
- `builtShareAt(built, x, y)`: the share at a point in metres from the raster's
  corner, interpolated between cell centres. The pavements ask it too.
- `paintBuiltGround(classes, plan, built, { value, minShare, over })`: writes
  `value` into every texel whose byte `over` marks and whose share is at least
  `minShare`. No error modes.

## Invariants & assumptions

- Only what `over` marks is painted over: the caller says which mapped land
  use a guess may replace (`ground-tint.ts`).
- Both rasters start at the same south-west corner.
- The square is cut at the window's edge, so the edge is not read as open
  ground. The result near the edge still depends on the window; the tint fades
  to the neutral there anyway.
- Only the buildings the caller has are counted: those of a tile that is not
  loaded yet read as open ground, so a town beside it can be painted green
  until the tile arrives and the tint is built again.
- The share is interpolated between cell centres, so the town's edge is finer
  than a cell.

## The threshold

Share of the unmapped ground painted as town at thresholds 0.05, 0.08, 0.10,
0.12, 0.15 and 0.20, reach 60 m, on the checked-in map extracts:

- Midtown Manhattan, Park Slope, Cologne's centre: 99 to 100 percent at all.
- Westminster 100 to 93, Shinjuku 100 to 93, Alexanderplatz 86 to 73 (wide
  squares and wasteland stay green).
- A suburb with 12 percent covered (Meggen): 94, 86, 70, 49, 27, 11.
- A village in woodland (Hinterzarten): 41, 17, 11, 6, 1, 0.

So a dense city does not depend on the value and a loose suburb does: 0.1 was
taken between the two. A reach of 40 or 90 m moves the dense places by a few
percent. What would reverse it: a suburb that shows patches of green and town
side by side (lower it), or farm clusters in open country turning beige (raise
it).

## The threshold of a dense town

Share of the residential, commercial and unmapped ground painted as `town` at
thresholds 0.2, 0.25, 0.3, 0.35 and 0.4, reach 60 m, 1.7 km around the centre:

- San Francisco 97, 94, 88, 79, 66. New York 96, 93, 91, 87, 81. Tokyo 94, 87,
  78, 65, 49. Mexico City 87, 81, 74, 66, 58. Cologne 81, 75, 69, 60, 50.
- Heidelberg 72, 58, 45, 32, 23. Bern 58, 41, 28, 18, 11. Lagos 70, 57, 43, 31,
  21 (many houses are not mapped).
- A suburb with gardens (Meggen) 22, 9, 6, 3, 0; a village (Hinterzarten) 15, 3,
  0, 0, 0.

What would reverse 0.3: suburbs that look paved (raise it), or city blocks that
stay earthy (lower it to 0.25, which paves a tenth of Meggen). A town whose
houses are missing in the map stays earthy at every value.

Cost: 18 to 26 ms more per build at a 2.6 km window, in the worker, only for a
look that asks for it (medians of 15, two sites, desktop).

## Tests

- `built-up-ground.test.ts`: the shares against a plain count, the town's edge
  at the threshold and finer than a cell, all and nothing covered, a class
  kept.
- `built-up-ground.property.test.ts`: for rasters of any size, the shares are
  the plain means in 0 to 1 (squares larger than the raster too), a class is
  never overwritten, and a further building never takes town away.
- `ground-tint.test.ts` ("buildGroundTint with built-up ground"): close houses
  against a lone farm, mapped land use kept, off by default, midtown Manhattan
  and the city option.
