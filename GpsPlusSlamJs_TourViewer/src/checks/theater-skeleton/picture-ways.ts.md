# picture-ways.ts

## Purpose

The ways a picture comes to the page: a chosen file, the paste button, Ctrl+V, and a drop.

## Public API

- `listenForPictures(document, { open, say })` listens for good. `open` gets whatever a person brings: pictures and the files of characters. Gives `chooseFile()`, which opens the choice of a file.
- Throws when the page has no element that is needed.

## Invariants & assumptions

- "Open" and "Paste" stand in the dock and once more in "New character", and do the same.
- A paste into a text field stays there. One without a picture says so.
- All files of one drop are given at once, in their order.
- The same file can be chosen twice in a row.

## Tests

`playwright-tests/theater-skeleton.spec.js` chooses and drops; what a paste has in it is tested in `src/characters/clipboard-picture.test.ts`.
