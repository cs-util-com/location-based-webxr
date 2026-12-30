# maker-bottom.ts

**Purpose:** what a sheet has below its upper row on the maker page: what the drawings are called, and what of the lower row is saved.

## Public API

- `LOWER_LABELS`: the names under the drawings, in the order of the sheet: the lower row (0 to 3) and the eight below it in a sheet of 16 (4 to 11).
- `bottomToSave(bottom, leftOut): { frames, sizes } | null`: the four cells and their sizes for the library (`CharacterBottom`). A drawing in `leftOut` (0 to 3) is an empty cell with the size `null`; other numbers in it are none of the row. `null` when the sheet has no lower row or nothing of it is taken.

## Invariants

- The upper row is no matter of this module: it is always needed.
- Pure; the frames that stay are the same objects.

## Example

```ts
const lower = bottomToSave(cut.bottom, draft.leftOut);
const sheet = lower && composeSheet(lower.frames);
```

## Tests

`maker-bottom.test.ts` (some, none and all left out, no row).
