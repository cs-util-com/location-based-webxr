# figure-source.ts

## Purpose

Where the figures of the page come from that are no file: the built-in ones, the saved ones and the drawn ones. A file is the matter of `picture-figures.ts`.

## Public API

- `BUILT_IN`, `DRAWN`, `savedFigures()`, `savedCharacter({ libraryId, name })`: each a `FigureChoice` with a `name` and `load()`.
- `load(tell)` tells its steps in words, gives a `FoundFigure`, or `null` when nothing came of it and the person knows.
- It rejects, with words to show, when no figure can be made of it.
- `FoundFigure.skeleton`: the one it comes with, `null` for none; missing, it is the one kept under `key`. `unsaved`: what is needed to save it again. `isAlone`: a picture of one figure, which nobody saves. `source`: the picture and its cut, for a sheet that was opened. `replaces`: the key of the character whose new cut this is, whether that one is still there, and where it stood in the pictures of this one. `savedFigures()` rejects when this browser keeps no characters.

## Invariants & assumptions

- The characters of the device are only read.
- `key` names a figure for good.

## Tests

`playwright-tests/theater-skeleton.spec.js` opens a drawn one, a built-in one, a sheet, a broken sheet, a saved one and one figure alone.
