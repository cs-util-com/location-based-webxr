# `road-symbols.ts`

## Purpose

The flat signs on a lane: turn arrows, the bicycle, the word BUS.

## Public API

- `laneArrow(turns) -> RoadSymbol | undefined`: one stem with a head for each of the
  `turn:lanes` values; undefined for none, `none`, merging lanes and unknown words.
- `BICYCLE`, `BUS`.
- `RoadSymbol`: `shapes` (convex, metres along the way of travel and left of the lane's
  middle) and `lengthM`.

## Invariants & assumptions

- Stretched along the road as real ones are, to be read at a low angle.
- Every shape is convex, as `roadBrush().shape` asks.

## Tests

`road-symbols.test.ts`: sides, no arrow, several ways in one, convex and inside a lane.
