# maker-bottom.ts

**Purpose:** what of the lower row of a sheet is saved.

## Public API

- `bottomToSave(bottom, leftOut): { frames, sizes } | null`: the four cells and their sizes for the library (`CharacterBottom`). A drawing in `leftOut` (0 to 3) is an empty cell with the size `null`; other numbers in it are none of the row. `null` when the sheet has no lower row or nothing of it is taken.

## Invariants

- The upper row is no matter of this module: it is always needed.
- Pure; the frames that stay are the same objects.

## Example

```ts
const lower = bottomToSave(cut.bottom, leftOut);
const sheet = lower && composeSheet(lower.frames);
```

## Tests

`maker-bottom.test.ts` (some, none and all left out, no row).
