# library-sheet.ts

## Purpose

Makes of a character that the maker saved what the theater's figure takes (`FigureSheet`, `FigureSize`).

## Public API

- `performerOf(frames: Blob) -> Promise<Performer>` - rejects when the blob is no picture or nobody is in it.
- `planSheet(pictures) -> SheetPlan | null` - the pure part: what is kept of the pictures, size, neck.
- `faceBoxOf(picture, layout) -> Box` - the square around head and shoulders, in pixels; it can reach over the edge. `faceBoxIn(picture)` finds the head itself; `null` when nobody is there.
- `cutOut(file, boxesIn) -> Promise<canvas[]>` - what lies in the picture `file` in the boxes that `boxesIn(width, height)` gives; rejects when it is no picture. `isEmpty(pixels)` - nobody is in it.
- `mouthsOf(frames)` - at rest, half open and wide open; rejects when it is no picture.
- `idleOf(frames)` - the picture at rest; rejects as `performerOf` does. `pixelsOf(canvas)`, `penOf(canvas)`, `canvasOf(w, h)`.
- `Performer` - `{ sheet, size, scale, sure }`; `scale` makes it as tall as a person.
- `PERSON_M` - 1.7.

## Invariants & assumptions

- A saved character has no height. It gets the King's.
- The three pictures are cut alike, and about the middle of the cell: there the maker put the legs, and there the figure is mirrored when it turns its back.
- A hand that is raised above the head makes the picture taller, not the person.
- The maker makes a broad figure smaller until it fits its cell, feet at the bottom, so the head can be anywhere in the cell. The small picture therefore goes by the head that was found, not by a part of the cell.
- The fourth picture (pointing) is not used.

## Tests

`library-sheet.test.ts` for the plan and the small picture; decoding in `playwright-tests/character-try-out.spec.js`.
