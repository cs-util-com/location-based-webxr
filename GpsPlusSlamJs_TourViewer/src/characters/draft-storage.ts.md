# draft-storage.ts

**Purpose:** where this browser keeps the description of the next character (`characters:maker-draft`).

## Public API

- `storedDescription()`: the words, at most 2000 characters; empty when there is none, for a broken text, and in a browser that keeps nothing.
- `keepDescription(text)`: gives whether the words are in the storage: a page that reads them back after a failed write would lose them.

## Invariants & assumptions

- What is read is not trusted: anything but an object with a text in `desc` counts as none.
- A browser may have an older entry with the steps of an unfinished character. Its description counts, unless `savedId` says that a character was saved with it; the rest goes with the next change of the words.
- Saving a character does not empty the description: a picture is saved as soon as it is opened, and when it came out badly the same words are wanted for another try.
- A page that is open in another tab holds its own copy and writes that at its next change.

## Tests

`draft-storage.test.ts`.
