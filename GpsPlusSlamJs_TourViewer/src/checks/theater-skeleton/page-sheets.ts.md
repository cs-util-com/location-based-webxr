# page-sheets.ts

## Purpose

The sheets that come up from the lower edge of the page, and the place of the short notes.

## Public API

- `createPageSheets(sheets, notes)` gives `open(sheet)`, `closeAll(other?)` (all but `other`), `closeTop()` (the one that was opened last, and whether there was one) and `isAnyOpen()`.
- The ✕ of a sheet and a tap beside it close it.

## Invariants & assumptions

- The notes stand over an open sheet, which leaves them their room (`skeleton-page.css`).
- Nothing outside of the uppermost open dialog can be tapped or is read out, so `notes`, with its Undo, is always moved into that one, and back to the page after the last.
- Each sheet has an element `.close`; else this throws.

## Tests

`page-sheets.test.ts` (the notes go along when a sheet opens and closes); `playwright-tests/theater-skeleton.spec.js` presses Undo over the open list.
