# figure-ground.ts

## Purpose

A figure's picture as a coarse grid, and ways measured inside of its outline.

## Public API

- `groundOf(pixels, rows = 240) -> Ground`: a cell is solid when the pixel in its middle is.
- `runsIn(ground, y) -> Run[]`: all that is solid in a row, from left to right; the end of a `Run` is the first cell after it.
- `spread(ground, seeds, isOpen) -> { far, from }`: the way from the nearest seed to each cell, in cells, and which seed that was. `Infinity` and -1 where no way leads.
- `depthOf(ground)`: how deep each cell lies inside of the outline.
- `toCell`, `toSpot`, `cellAt`: between spots of a skeleton and cells. `toLine`: from a place to a line between two others.

## Invariants & assumptions

- A way goes in eight directions, so it is up to 8 % longer than a straight one.
- A gap narrower than a cell is closed. `cellAt` gives the nearest cell for a spot outside of the picture.

## Tests

`figure-ground.property.test.ts`; through `figure-skin.test.ts` and `skeleton-guess.test.ts` on whole figures.
