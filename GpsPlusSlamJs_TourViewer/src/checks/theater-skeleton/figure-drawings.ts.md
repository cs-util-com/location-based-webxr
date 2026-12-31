# figure-drawings.ts

## Purpose

All drawings of a sheet beside the figure that is made of it, and which of them its skeleton can bend.

## Public API

- `figureOfSaved(library, id, leftOut?, most?)`: the figure of a saved character. `leftOut`: how it will be with those drawings left out, before the record says so. `most`: only so many of the first drawings are read; `SHAPE_DRAWINGS` are enough for the edge of the figure, `WALK_DRAWINGS` for its step as well. Rejects when it is gone, cannot be read, or when nobody is in its first drawing.
- `drawingsToSave(request)`: the pictures of a character that is about to be saved, for `figureOfSaved` to read; what its `leftOut` names is left out.
- It gives `{ sheet, sure, drawings }`. `drawings.shown`: every drawing without the air around it, with its name and its size in heights of the figure; `isOut` for one that a person left out and can take in again. `drawings.isBackTheWrongWay`: the check of the maker (`back-check.ts`), made on the saved pictures. `drawings.own`: the strike, cast and guard, how much of the outline each shares with the first drawing (`stance.ts`), whether it is bent, and its picture with its `Frame` (`drawing-place.ts`). `drawings.step`: the sixth drawing, when it shows a step that can walk (`step-guess.ts`) and is not left out.
- `skeletonIn(skeleton, frame)`: the skeleton of the figure for a picture that reaches further than the first one.
- `NO_DRAWINGS`: for a figure that is no sheet.

## Invariants & assumptions

- The step is read in a task of its own, with a rest before and after it: its skeleton takes as long to guess as that of the figure.
- What is left out is only shown: it is no back, no movement of its own, and has no part in the edge of the figure.
- The figure itself is cut from its mouths and its back alone, as before. A skeleton that is kept for it goes on to fit, whatever the other drawings are like.
- All sizes are undone exactly: a drawing of the lower row is 1 / size, one of the last eight 1 / (0.5 size) times as large in the first cell, each about the middle of its cell and the line of its feet.
- A drawing that is bent is laid over the first one first (the `fit`). One that is not keeps its place and size.
- The pictures of `own` have the same middle as the figure, but may be wider and higher: small lines at a weapon would be cut off else.

## Tests

`figure-drawings.test.ts`: a back that is left out and taken in, its edge, a strike, the drawing of a step, and that a figure is the same before its save and after it. `playwright-tests/theater-skeleton.spec.js` opens a sheet and a saved character; `skeletonIn` in `figure-builder.test.ts`; where a drawing is placed in `drawing-place.property.test.ts`.
