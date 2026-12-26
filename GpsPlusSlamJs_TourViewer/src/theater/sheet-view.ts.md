# sheet-view.ts

## Purpose

What the sheet of a character shows, as values, so that it can be tested without a page.

## Public API

- `sheetView(state) -> SheetView | null` - `null` while no sheet is open.
  - `name`, `trouble` (what went wrong, else empty), `isMaking`, `canUndo`, `canRedo`, `canCompare`.
  - `movement` - how it is corrected.
  - `way` - in which way all changed voices are made.
  - `voice` - the settings; `readyId` - the ready voice that sounds like them, or `null`.
- `wordsOf(key, value) -> string` - what the place of a slider means.
- None throws.

## Invariants & assumptions

- Undo and redo in the sheet lead only over the changes of this character's settings: a take that was kept before is not undone out of a sheet that does not show it.
- Whether a sheet is open says `sheetOf` (`pin-view.ts`).

## Example

```ts
sheet.render(sheetView(store.getState()));
```

## Tests

- `sheet-view.test.ts` - the words over each range, whose steps can be undone, the ready voice, the way, the strip below it, and what is said while a voice is made or cannot be.
