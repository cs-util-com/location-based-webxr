# window-layout.ts

## Purpose

Where the floors, bays, windows and the door of a front are. Windows come as
grids of equal cells (`WindowRun`), since a grid is one rectangle to draw.

## Public API

- `layoutFront(front) -> FrontLayout` - `storeys`, `runs`, and `door` on the main
  front of a building that stands on the ground.
- `storeysOf(front) -> Storey[]` - the floors, lowest first, each with the
  stretch nothing covers. Empty for a wall under 1.8 m.
- `windowsOf(run) -> WindowPlace[]` - every window of a grid as a rectangle, for
  sills, shutters or balconies. A group of two or three is one place.
- `windowInCell(run, col, row)` - one of them, as shares of its cell.
- `cellUnit(seed, col, row, salt)` - a number in 0..1, the same here and in the
  shader. `GAP_SALT` is the one that leaves a cell empty.

No error modes.

## Rules

- **Whole bays** between two corner margins of 0.35 to 1.1 m, one margin per
  building.
- **Floors** as mapped when they are 2.2 to 7 m high, else from the type's.
- **Grids end** where the free stretch changes, at the ground floor, at a low or
  bare top floor, at a middle with pairs (`axis`) and at a stair, whose windows
  lie half a floor higher.
- **Inside a grid** every second or third window may be smaller, with the others'
  upper edge; some cells are empty; odd rows may stand aside.
- **A shop** only on street fronts that are no ends, in wide bays of its own.
- **Backs** have wider bays and some gaps.
- **The door** takes a bay of the ground floor; in a shop or a band of glass the
  glass goes on and `freeM` is 0 (shop).
- **Bands of glass** run on over kinks, around towers without a gap.

## Invariants

- No window crosses a corner, the eave, the foot, a cover or another window.
- A grid has at most `MAX_CELLS` (255) cells each way.

## Tests

`window-layout.test.ts` (with a property over sizes and kinds),
`window-runs.test.ts`.
