# `worker/cell-order.ts`

## Purpose

Which map cells the city is drawn from, and in which order they are built. The
order decides who draws what: neighbouring cells' data overlap, and an item in
two of them is drawn by the earlier one.

A cell here is one res-7 fetch cell. Its data is everything in its bounding
box, which reaches into its neighbours.

## Public API

- `cellUnder(position)`: the fetch cell the position lies in.
- `ringFlower(position)`: that cell and its six neighbours.
- `cityCells(held, position, area?): { visited, all }`: the cells to draw. `all` is
  the held ones of the seven and `visited`, the nearest
  `KEPT_VISITED_CELLS` (6) held cells beyond the seven, measured from the middle
  of the user's cell, so that a walk inside it changes no choice. Where `area` (`build-window.ts`)
  holds the seven whole, a visited cell outside its box is left out, because no
  ground lies under it.
- `planOrder(previous, cells, position)`: the previous order without the cells
  that left, then the new ones (`userFirst`).
- `userFirst(cells, position)`: the user's own cell, then the nearest.
- `nearestFirst(cells, position)`: by the distance of the cell's centre, ties by
  id. Longitude differences are wrapped, so the antimeridian is near.

## Invariants & assumptions

- **A cell keeps its place once it has one.** A later arrival goes to the end,
  so it changes nothing that is already built.
- **The user's own cell is not simply the nearest centre.** At a cell's corner
  a neighbour's centre can be nearer.
- **Visited cells are limited**, because each one is drawn and built again on
  every move. With the seven at most thirteen cells are drawn. The limit does
  not touch the index, which keeps the data of every visited cell.
- Pure: the same held cells give the same answer in any order.

## Examples

```ts
const { all } = cityCells(heldCells, position, area);
order = planOrder(order, all, position);
```

## Tests

`cell-order.test.ts`: the held cells of the seven, the six nearest visited,
seven at most without visited ones, and none beyond the far ground; the start under the user where a
neighbour's centre is nearer; places kept, left cells dropped, new ones
appended; no dependence on the given order. The wrapped longitude is tested
through `ring-cells.test.ts`.
