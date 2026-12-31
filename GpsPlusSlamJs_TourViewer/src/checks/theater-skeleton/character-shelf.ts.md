# character-shelf.ts

## Purpose

Lists, renames and deletes the characters of this device for the skeleton page.

## Public API

- `createCharacterShelf({ library, dispatch, offers, say })` gives:
  - `refresh()`: reads the list anew. Never rejects; a fault goes into the state.
  - `rename(id, name)`: rejects with words to show.
  - `remove(entry, back)`: hides it, offers Undo in `offers`, and calls `back` when that is pressed.
  - `room()`: resolves when the folders of all that were deleted until now are gone, or when they are to stay after all. Never rejects.
  - `settled()`: the same without waiting for an Undo: what was deleted goes now.

## Invariants & assumptions

- A removed file cannot be read back, so the folder and the skeleton go only when Undo is gone: after its six seconds, or when the next one is deleted.
- **A page that closes before that keeps the character whole.** It is in the list again the next time. Losing one that somebody still wanted is worse than deleting one twice.
- One that cannot be removed is in the list again, with the reason.
- Of several readings of the list the last one counts.

## Tests

`character-shelf.test.ts`; `playwright-tests/theater-skeleton.spec.js` deletes one, takes it back with its corrected point, and deletes it for good.
