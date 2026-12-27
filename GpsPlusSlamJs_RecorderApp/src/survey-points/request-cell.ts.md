# `survey-points/request-cell.ts`

## Purpose

Turns a position into the box that is asked for, so that a request tells the server the cell the user is in and nothing finer, and decides when the user has left a cell.

## Public API

- `cellAt(sourceId, position) -> string`: the key of the 200 m cell that holds a UTM position, for example `nw/400000/5000000` (source, then the south-west corner).
- `requestBox(cell) -> UtmBox`: the cell plus 50 m on each side, so 300 m wide.
- `hasWalkedOut(cell, position) -> boolean`: true when the position is more than 25 m outside the cell.

None throws. `requestBox` and `hasWalkedOut` take a key made by `cellAt`.

## Invariants and assumptions

- **Every position of a cell gives the same box,** to the digit.
- Cells are aligned to multiples of 200 m in the grid of the source's zone.
- **25 m of slack:** a fix that jitters at a border causes no second request. The box reaches 50 m past the border, so the user still sees marks ahead until the next load.
- A key and a box say where the user is to about 300 m: neither may be logged.

## Example

```ts
const cell = cellAt('nw', { east: 400110, north: 5000220 });
requestBox(cell); // { minE: 399950, minN: 5000150, maxE: 400250, maxN: 5000450 }
```

## Tests

- `request-cell.test.ts`: the box, the border, 24 m and 26 m past it.
- `request-cell.property.test.ts`: the box depends on the cell alone and holds every point of it with 50 m to spare.
