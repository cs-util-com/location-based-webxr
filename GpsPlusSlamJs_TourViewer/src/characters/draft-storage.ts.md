# draft-storage.ts

**Purpose:** where the unfinished character is kept in this browser (`characters:maker-draft`), and its description alone, for a page that knows no more of it.

## Public API

- `storedDraft()`: what is there, unchecked, for `draftOf`; `null` for nothing, a broken text or a browser that keeps nothing.
- `keepDraft(draft)`: writes all of it. Gives whether it was written; a failed write changes nothing.
- `storedDescription()`, `keepDescription(text)`: only its description. All else of the draft stays; the mark that its prompt was copied goes with a change of the words. `keepDescription` gives whether the words are in the storage: a page that reads them back after a failed write would lose them.

## Invariants & assumptions

- A draft that was saved as a character counts as none: its words describe that one, and a new description starts a new draft.
- A page of the maker that is open in another tab holds its own copy and writes that at its next change.

## Tests

`draft-storage.test.ts`.
