# name-places.ts

## Purpose

Where the names of the points stand: in a column on each side of the figure.

## Public API

- `placeNames(names, figure, free) -> PlacedName[]`: only those whose point is within `free`. `NAMES`: their height and the air around them, pixels.

## Invariants & assumptions

- No name covers another one, at any zoom, as long as a column has room for its names (8 of them need 176 pixels).
- They stand beside the figure while there is room, and at the edge of the screen when it is zoomed in.

## Tests

`name-places.property.test.ts`.
