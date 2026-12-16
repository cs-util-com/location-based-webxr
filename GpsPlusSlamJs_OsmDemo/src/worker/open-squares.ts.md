# `worker/open-squares.ts`

## Purpose

Finds the pedestrian squares that one map cell cannot place alone, and the roads
that decide how they lie.

A square lies under the roads that cross it. A cell's data holds every road that
enters the cell's box and may lack one beyond it. So a square that reaches out of
the box can be placed too high and bury a path that only a neighbour knows: up
to 0.76 m in a midtown with real heights, and visible from 60 m. The builder
(`city-builder.ts`) builds these squares apart, from the roads of all held cells.

## Public API

- `openSquares(cell, features): OsmFeature[]`: the squares among `features`, the
  data of `cell`, that a road outside that data can cross.
- `roadsOver(squares, features): OsmFeature[]`: the roads among `features` that
  may cover a point of a square.

## Invariants & assumptions

- A square is a `highway` with `area=yes` (`isPedestrianArea`). One that is also
  a building, a building part or a barrier is left to its cell, because it is
  drawn as that too.
- A square is open when its box, widened by 15 m, is not inside the cell's box.
  15 m is more than half of the widest streets, so a road whose centre line stays
  outside the box and covers a point of a square left out here is not expected.
- A road counts with its whole width on each side, twice what it covers on a
  straight run, because a sharp turn's corner reaches that far.
- Both compare boxes only. A road too many costs a little time and changes
  nothing, because the library looks up the road under each point again.

## Examples

```ts
const squares = openSquares(cell, featuresOfCell);
const roads = roadsOver(squares, featuresOfAllCells);
```

## Tests

`open-squares.test.ts`: which squares are open and which roads count. What the
city looks like with them is in `city-builder.test.ts` and
`city-builder.property.test.ts`.
