# name-places.ts

## Purpose

Where the names of the points stand: in a column on each side of the figure.

## Public API

- `placeNames(names, figure, free, taken?, chosen?) -> PlacedName[]`: only those whose point is within `free`, and that cover nothing of `taken`. `chosen`: the name that is there all the same. `NAMES`: their height and the air around them, pixels.

## Invariants & assumptions

- No name covers another one, at any zoom, as long as a column has room for its names (8 of them need 176 pixels).
- Where most names of a side would cover something, none of that side is there: a few would look as if the others were forgotten.
- The chosen one stands over, under or beside its point where its place in the column is taken, and alone. Only where all four are taken it covers something.
- They stand beside the figure while there is room, and at the edge of the screen when it is zoomed in.

## Tests

`name-places.property.test.ts`.
