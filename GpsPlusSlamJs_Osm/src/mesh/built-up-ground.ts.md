# `built-up-ground.ts`

## Purpose

Which ground is built up, from the buildings alone: the share of a square
around each point that footprints cover, against one threshold. The ground
tint (`ground-tint.ts`, `builtUpGround`) uses it to paint a city block with no
mapped land use as town while open country with none stays the neutral.

## Public API

Internal to the library (not exported from its index).

- `BUILT_UP_CELL_M` (8), `BUILT_UP_REACH_M` (60), `BUILT_UP_MIN_SHARE` (0.1).
- `coveredShares(covered, width, height, reach) -> Float32Array`: per cell the
  share of covered cells in the square of `reach` cells to every side, cut to
  the raster. `covered` is 0/1, row-major.
- `paintBuiltUpGround(classes, plan, covered, cells, value)`: writes `value`
  into every 0 texel of `classes` whose interpolated share is at least the
  threshold. No error modes.

## Invariants & assumptions

- A texel that already has a class keeps it: mapped land use always wins.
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
