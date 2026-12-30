# library-panel.ts

## Purpose

The sheets of the characters of this device: the list, what can be done with one, its name, and the prompt for a new one.

## Public API

- `createLibraryPanel(document, { library, shelf, sheets, state, describe, choose, remove, say })` gives:
  - `draw(state)`: puts what is known into the sheets. Only what changed is built anew.
  - `openList()`: opens the list and reads it anew.
  - `askName(libraryId)`: opens the one place where a name is changed. Does nothing for one that is not in the list.
- Throws when the page has no element that is needed.

## Invariants & assumptions

- A name that is refused stays in its field, with the reason below it.
- The description is that of the maker page (`draft-storage.ts`): read when the sheet opens, written with each letter.
- When the browser does not copy the prompt, its text is selected.
- The small picture of a character never changes, so it is read once.

## Tests

`playwright-tests/theater-skeleton.spec.js`.
