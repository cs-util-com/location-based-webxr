# characters-slice.ts

## Purpose

What the page knows of the characters of this device, and the description of the one that is about to be made.

## Public API

- `charactersReducer`, `charactersActions`, `CharactersState`.
- `shownCharacters(state)`: those that a person sees, newest first; `null` until the device was asked.

## Invariants & assumptions

- A character that was deleted is in `leaving` as long as that can be taken back. It is still on the device, and only out of sight.
- `trouble` says why the list cannot be read. What was read before stays.
- `made` has the ids that were saved since the page was opened.
- Pictures are not here.

## Tests

`character-shelf.test.ts` runs it with the shelf.
