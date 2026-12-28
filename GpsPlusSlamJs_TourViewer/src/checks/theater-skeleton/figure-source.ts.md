# figure-source.ts

## Purpose

Where the figures of the page come from.

## Public API

- `BUILT_IN`, `DRAWN`, `savedFigures()`, `pictureFigure(file)`: each a `FigureChoice` with a `name` and `load()`.
- `load()` rejects, with words to show, when no figure can be made of it. `savedFigures()` rejects when this browser keeps no characters.

## Invariants & assumptions

- The characters of the device are only read.
- `key` names a figure for good: a picture file is known again by its name, size and date.
- A picture file is one figure on clear ground.

## Tests

`playwright-tests/theater-skeleton.spec.js` opens a drawn one and a built-in one.
