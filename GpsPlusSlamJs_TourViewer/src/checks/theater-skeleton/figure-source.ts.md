# figure-source.ts

## Purpose

Where the figures of the page come from.

## Public API

- `BUILT_IN`, `DRAWN`, `savedFigures()`, `pictureFigure(file, cutter)`: each a `FigureChoice` with a `name` and `load()`.
- `load(tell)` tells the steps of the cut in words.
- It rejects, with words to show, when no figure can be made of it. `savedFigures()` rejects when this browser keeps no characters.

## Invariants & assumptions

- The characters of the device are only read.
- `key` names a figure for good: a picture file is known again by its name, size and date.
- A picture file goes to the maker's own cut. What that takes for a sheet becomes a figure with all of its drawings; what it refuses as a broken sheet (`cut-words.ts`) is refused here in the same words; everything else is one figure on clear ground, as `own-picture.ts` reads it.
- A photo or a sheet whose background cannot be taken away is not known for a sheet: it opens as one figure.

## Tests

`playwright-tests/theater-skeleton.spec.js` opens a drawn one, a built-in one, a sheet, a broken sheet, a saved one and one figure alone.
