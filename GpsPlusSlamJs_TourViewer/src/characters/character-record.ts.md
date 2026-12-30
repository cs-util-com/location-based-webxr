# character-record.ts

**Purpose:** the small JSON record that describes one character on this device (`character.json`) and inside an exchange file, with its validation and its naming rules.

## Public API

- `CHARACTER_FORMAT` (1), `DEFAULT_TOOL`. A name is cut to 40 characters (module-private `NAME_MAX`).
- `CharacterRecord { format, libraryId, name, autoName, createdAtIso, steady, describedAs, tool, bottomRow?, actions? }`.
- `POSE_NAMES`: the 16 drawings of a sheet in their order, in words.
- `ActionSizes`: the same as `BottomSizes` for the eight drawings below the lower row (strike to defeated face down), against half the scale of the first pose (`sheet-align.ts`). Read by the same rules: `actions` that do not read are none.
- `BottomSizes`, `bottomSizesOf(v)`: the lower row, one entry for back, step, raised and hurt: how large the figure is in its cell against the first pose (`SMALLEST_SIZE` 0.1 up to 1, `isBottomSize`; `sheet-align.ts`), or `null` for a drawing that was left out. `undefined` for anything else and for four `null`s: then `recordOf` gives the record without it, for the four poses are a character by themselves.
- `recordOf(input: unknown): CharacterRecord | null`: the record when every field is well formed (`libraryId` matches `/^c[0-9a-z]+$/`, `createdAtIso` is an ISO date, the name is 1 to 40 characters after trimming), else `null`.
- `ImportedRecord` and `importedRecordOf(input)`: what an exchange file's record says: `ok` with its fields, `newer` when its `format` is above ours, or `unreadable`. `skeleton` is among its fields when `versionedIn` of `theater/kept-skeleton.ts` takes it; one that is broken or of another version is none, and the character is read all the same. `CharacterRecord` has none: on the device it is kept elsewhere (`character-library.ts.md`).
- `nameProblem(name)`: the words to show when a name cannot be used, or `null`.
- `cappedName(name)`: trimmed, inner whitespace collapsed, cut to 40 characters.
- `nextGuideName(taken)`: "Guide 1", "Guide 2", ..., the first not taken.
- `newLibraryId(now, random)`: a fresh folder name from the time and a random part.
- `libraryIdTime(id)`: the time a library id was made at, or null for an id that holds none (the library's tidy-up judges a folder's age by it).

## Invariants

- The least size is 0.1, for who draws the figure makes it larger by 1 / size. Drawn sheets give 0.92 for a staff that reaches 0.45 of the figure's height over the head, 0.83 for 0.8, and 0.33 for a spear held level as long as the figure; 0.1 takes one of about three times its height.

- A lower row does not raise `CHARACTER_FORMAT`: a page that does not know it reads the character with its four poses. When such a page renames it the record forgets the lower row. The same goes for `actions`: their pictures stay in the folder, but nothing tells of them.

- A stored record must be a JSON object that is no array: the guard is the
  framework's shared `isJsonObject` (`utils/json-guards`, deep-imported),
  not a local copy.
- Nothing here throws on bad input; validation answers with `null` or a refusal kind.
- `libraryId` is made only here and used only as a folder name, so its pattern is what keeps a record from naming another folder.

## Tests

`character-record.test.ts` (each field's validation, a skeleton that reads and those that do not, a newer format, naming and the id pattern).
