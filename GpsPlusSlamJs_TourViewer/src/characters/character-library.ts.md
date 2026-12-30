# character-library.ts

**Purpose:** the on-device library of characters: one folder per character holding `frames.png` (the four-pose sheet), `bottom.png` where the sheet had a lower row (back, step, raised and hurt in four cells of the same size, that of a drawing which was left out empty), `action-1.png` to `action-8.png` where it had 16 (strike to defeated face down, a square of 512 pixels each, no file for one that was left out), `image.png` (the first pose) and `character.json`, written last, so a folder without it is a save under way or an interrupted one. Only one older than `UNFINISHED_AGE_MS` (10 minutes, by the time in its id; an id with no time counts as old, one dated ahead of the clock counts as young) is taken as interrupted; a younger one may be another tab's save in flight and is left alone. Ten minutes covers a save (under a second even on a slow phone) and a background tab the browser froze mid-save, with room; the cost is only that a real leftover waits that long.

## Public API

- `LibraryStore { ids, read, write, remove }`: the device seam (`opfs-library-store.ts` in the page, an in-memory store in the tests).
- `createCharacterLibrary(store, clock?)` returns a `CharacterLibrary`:
  - `save(req)` (module-private `SaveRequest` shape): tidies away interrupted folders, writes the pictures, then the record. An empty name becomes the next free "Guide N" with `autoName: true`.
  - `list()`: `{ entries (newest first), interrupted }`; `interrupted` counts interrupted folders and records that do not read.
  - `rename(id, name)`, `remove(id)`, `files(id)` (`{ record, frames, image, bottom? }`), `action(id, i)`, `tidy()` (removes interrupted folders).
  - `UNFINISHED_AGE_MS`: the age above.
- Errors are plain `Error`s whose message is shown as is ("This character is no longer on this device.", a `nameProblem` text).

- `CharacterBottom { sizes, picture }`: the lower row, in `save` and out of `files`. `sizes` is `bottomRow` of the record.
- `CharacterAction { size, picture }`: one of the eight drawings of a sheet of 16 below its lower row; `CharacterActions`: all of them, `null` for one that was left out, in `save`. `actionSizes(actions)` is what the record says of them: `{ actions }`, or `{}` when none is there.
- **`action(id, i)`** (0 strike to 7 defeated face down) reads one of them when it is asked for, `null` for one that is not there. `files` has none, for each that is drawn as a texture costs memory; `record.actions` says which there are.

## Invariants

- **`frames.png` is the same file with and without a lower row,** so tours and all others who read the four poses see no difference.
- Of the lower row a play shows the back. Step, raised and hurt are only kept: they are for figures that walk, strike and are hit, and no screen plays them yet.
- A record that tells of a lower row whose picture is missing gives a character without one.
- A character without the eight has the record it had before there were such sheets, byte for byte.
- The eight are only kept so far: no play shows them.

- `character.json` is always the last write of a save, so a reader never sees a record whose pictures are missing.
- A record that does not read (perhaps written by a newer version) is counted but never removed.

## Tests

`character-library.test.ts` (write order, automatic names, listing order, interrupted saves and their tidying, a folder's age swept from an hour in the future to an hour past the cap, another tab's save in flight surviving a save here, an id with no time, rename and remove, a failed write leaving no listed entry, a lower row with its record, without its picture and without any; the eight drawings one by one; a page that closes at each file of a save, and at a rename; the bytes of a record without the eight).
