# character-library.ts

**Purpose:** the on-device library of characters: one folder per character holding `frames.png` (the four-pose sheet), `bottom.png` where the sheet had a lower row (back, step, raised and hurt in four cells of the same size, that of a drawing which was left out empty), `action-1.png` to `action-8.png` where it had 16 (strike to defeated face down, a square of 512 pixels each, no file for one that was left out), `image.png` (the first pose) and `character.json`, written last, so a folder without it is a save under way or an interrupted one. Only one older than `UNFINISHED_AGE_MS` (10 minutes, by the time in its id; an id with no time counts as old, one dated ahead of the clock counts as young) is taken as interrupted; a younger one may be another tab's save in flight and is left alone. Ten minutes covers a save (under a second even on a slow phone) and a background tab the browser froze mid-save, with room; the cost is only that a real leftover waits that long.

## Public API

- `LibraryStore { ids, read, write, remove }`: the device seam (`opfs-library-store.ts` in the page, an in-memory store in the tests).
- `createCharacterLibrary(store, clock?, skeletons?)` returns a `CharacterLibrary`:
  - `save(req: SaveRequest)`: tidies away interrupted folders, writes the pictures, then the record. An empty name becomes the next free "Guide N" with `autoName: true`. When a write throws, the save removes its own folder and its skeleton and rejects with that first error; what cannot be removed waits for the tidying.
    - `skeleton?` of the request is kept under the new id before the record is written. When the browser cannot keep it the character is saved all the same, and the record that comes back has `isSkeletonLost: true` (never stored).
  - `list()`: `{ entries (newest first), interrupted }`; `interrupted` counts interrupted folders and records that do not read.
  - `rename(id, name)`, `remove(id)`, `files(id)` (`{ record, frames, image, bottom?, skeleton? }`), `action(id, i)`, `tidy()` (removes interrupted folders).
  - `UNFINISHED_AGE_MS`: the age above.
  - `remove(id)` removes the folder and then the skeleton of that id. When the folder cannot be removed it rejects and both stay.
  - `skeletons` is the browser's small storage (`pageStorage()` unless a test gives one), read and written only through `theater/kept-skeleton.ts`.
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
- **The skeleton that a person corrected is no file of the folder and not in the record:** the page of the skeletons writes it, and a second place could differ from the first. `files` reads it as it is now. A character without one is on the guess.
- A skeleton is there before its record and goes after its folder, so a page that closes in between never leaves a listed character without it. What it can leave is a skeleton that no character has, about 1 KB: that of a save goes with the folder at the tidying, that of a removal stays, as nothing looks for it.
- A record that does not read (perhaps written by a newer version) is counted but never removed.

## Tests

`character-library.test.ts` (write order, automatic names, listing order, interrupted saves and their tidying, a folder's age swept from an hour in the future to an hour past the cap, another tab's save in flight surviving a save here, an id with no time, rename and remove, a failed write leaving no listed entry, a lower row with its record, without its picture and without any; the eight drawings one by one; a page that closes at each file of a save, and at a rename; the bytes of a record without the eight; the skeleton: kept, handed out, corrected and forgotten, before the record wherever the page closes, not kept by a full browser, gone with its character only, still there after a removal that failed; a save that fails at each file leaves nothing and the others whole, and rejects with the first error).
