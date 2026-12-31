# drawing-checks.ts

## Purpose

What the page says of the single drawings of a sheet: what the checks found, and why one cannot be left out.

## Public API

- `drawingChecks(figure, picture)`: a map from the number of a drawing to `{ short, long }`, the words under it on the canvas and those in its sheet. `picture`: how the open picture talks; `null` when only the character is there.
- `whyItStays(index, isSaved)`: why a drawing cannot be left out, empty when it can.

## Invariants & assumptions

- A back that shows the item in the wrong hand is told at the back, until that is left out. No back at all is told at the first drawing; a back that a person left out is no fault.
- An unsteady body is told at the first talking drawing while the sheet talks as drawn. Only an open picture knows it: a saved character has one of the two ways, and nobody can choose the other any more.
- The first row stays: a character of every reader consists of it.
- The words are those of the maker (`cut-notes.ts`, `talk-choice.ts`).

## Tests

`drawing-checks.test.ts`.
