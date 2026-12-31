# library-panel.ts

## Purpose

The sheets of the characters of this device: the list, what can be done with one, its name, and the prompt for a new one.

## Public API

- `createLibraryPanel(document, { library, shelf, sheets, state, describe, choose, remove, isSaving, say })` gives:
  - `draw(state)`: puts what is known into the sheets. Only what changed is built anew.
  - `openList()`: opens the list and reads it anew.
  - `openNew()`: opens "New character" with the description that is kept.
  - `askName(libraryId)`: opens the one place where a name is changed. Does nothing for one that is not in the list.
- Throws when the page has no element that is needed.

## Invariants & assumptions

- The sheet for a name says whose it is, and gives it to that character, whichever is on the canvas by then.
- A character whose new cut is being saved is not renamed, deleted or shown: another one takes its place in a moment. The page says so.
- The keyboard focus stays in the list when its rows are made anew: at the same character, at the one in the place of a deleted one, or at "New character" when none is left.
- A name that is refused stays in its field, with the reason below it.
- The description is kept beside the characters (`draft-storage.ts`): read when the sheet opens, written with each letter. Where the last write failed it is not read: the words on the page are all there is.
- A prompt whose description has fewer than three characters is not copied: the page asks for one. An idea that is tapped becomes the description.
- When the browser does not copy the prompt, its text is selected.
- The small picture of a character never changes, so it is read once.

## Tests

`library-panel.test.ts` (whose name it is, the keyboard focus, one that is being saved, an empty description, the ideas, how many there are); `playwright-tests/theater-skeleton.spec.js`.
