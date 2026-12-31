# drawing-place.ts

## Purpose

Where a drawing of a sheet lies over the first one, and how much further it reaches. The arithmetic alone, so that a test can check it without a canvas; `figure-drawings.ts` draws with it.

## Public API

- `placeOver(cell, box, { size, edges, scale }, fit)`: the size of the canvas, where the whole picture is drawn on it, and the `Frame`.
- `Frame`: height, reach upwards and reach under the feet of that canvas, in heights of the figure.
- `feetOf(cell)`: the row of the feet.

## Invariants & assumptions

- A pixel of the drawing is `scale` times `fit.size` pixels of the first one, about the middle of the cell and the line of the feet.
- The canvas has the same middle as the figure and holds the figure's box and the whole drawing.
- `edges` are those of a picture in which something is opaque, and `box.h` is above 0: `performerIn` throws before for an empty first drawing.

## Tests

`drawing-place.property.test.ts`.
