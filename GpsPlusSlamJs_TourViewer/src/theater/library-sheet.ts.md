# library-sheet.ts

## Purpose

Makes of a character that the maker saved what the theater's figure takes (`FigureSheet`, `FigureSize`).

## Public API

- `SavedPictures` - `{ frames, bottom? }`, what the library has of one.
- `performerOf(saved) -> Promise<Performer>` - rejects when the blob is no picture or nobody is in it.
- `performerIn(mouths, back?) -> Performer & { box }` - the same of pictures that are read already; `box`: what of a cell is kept. Throws when nobody is in it. `asTall(picture, size)` - a drawing of the lower row as tall as the first.
- `planSheet(pictures) -> SheetPlan | null` - the pure part: what is kept of the pictures, size, neck.
- `faceBoxOf(picture, layout) -> Box` - the square around head and shoulders, in pixels; it can reach over the edge. `faceBoxIn(picture)` finds the head itself; `null` when nobody is there.
- `cutOut(file, boxesIn) -> Promise<canvas[]>` - what lies in the picture `file` in the boxes that `boxesIn(width, height)` gives; rejects when it is no picture. `isEmpty(pixels)` - nobody is in it. `edgesOf(pixels)` - around all that is opaque.
- `mouthsOf(frames)` - at rest, half open and wide open; rejects when it is no picture.
- `backOf(saved)` - the figure from behind; `undefined` when it was not drawn or left out. Where it is smaller in its cell than the front is, because something of it did not fit, it is drawn larger about its feet until it is as tall; what leaves the cell then is lost. Rejects as `mouthsOf`.
- `idleOf(frames)` - the picture at rest; rejects as `performerOf` does. `pixelsOf(canvas)`, `penOf(canvas)`, `canvasOf(w, h)`.
- `Performer` - `{ sheet, size, scale, sure }`; `scale` makes it as tall as a person.
- `PERSON_M` - 1.7.

## Invariants & assumptions

- A saved character has no height. It gets the King's.
- The pictures, the back with them, are cut alike, and about the middle of the cell: there the maker put the legs, and there the figure is mirrored when it turns its back.
- A hand that is raised above the head makes the picture taller, not the person.
- The maker makes a broad figure smaller until it fits its cell, feet at the bottom, so the head can be anywhere in the cell. The small picture therefore goes by the head that was found, not by a part of the cell.
- The fourth picture (pointing) is not used, nor are step, raised and hurt of the lower row, nor the eight below them, by the theater: nobody walks, strikes or is hit in a play yet.

## Tests

`library-sheet.test.ts` for the plan and the small picture; `own-picture.test.ts` for the back; decoding in `playwright-tests/character-try-out.spec.js`.
