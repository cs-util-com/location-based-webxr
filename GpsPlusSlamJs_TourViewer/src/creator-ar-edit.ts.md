# creator-ar-edit.ts

## Purpose

Editing the selected item in AR, as the creator's page (`creator-setup.ts`)
drives it. "Edit" on the item's card loads the late code
(`ar-edit-loader.ts`), makes the sheet (`ar-edit/ar-sheet.ts`) and opens it.

## Public API

- `wireCreatorArEdit({ loader, host })` - `host` is the sheet's
  (`ArSheetHost`, `ar-gesture-host.ts`). Returns a `CreatorArEdit`:
  - `open()` - "Edit" was tapped. The store says `opening` until the code is
    there, which the card shows as "Opening…". On a failure it goes back to
    `closed` and `host.say` gets the reason: `SHEET_NOT_LOADED` without a
    connection (the next "Edit" tries again), `SHEET_BROKEN` when the code
    broke off on its way or the sheet could not be made. Does nothing
    without a selection or while the sheet opens or is open.
  - `ahead()` - an AR visit began: the code is loaded when idle.
  - `follow()` - the page's store changed.
  - `close()` - closes the sheet. What is still being typed is written by
    the time it returns. True when the sheet was open and keeps a typed
    text that was refused.
- `SHEET_NOT_LOADED`, `SHEET_BROKEN` - what a failure says. The second asks
  for a reload of the page (`ar-edit-loader.ts` says why).

## Invariants & assumptions

- What is open is the store's (`creator-selection-slice.ts`); nothing of it
  is kept here.
- A sheet given up while its code loads (the item let go, a Finish) stays
  closed, and its failure is not said.
- One sheet for the page's life, so it still has a refused text when it is
  opened again.
- **Whoever reads the tour for good closes the sheet first**: a Done, and a
  visit's end before its settle. `creator-setup.ts` does both. On a Done
  over a refused text the creator stays once and reads why.

## Examples

```ts
const arEdit = wireCreatorArEdit({ loader: createArEditLoader(), host });
store.subscribe(() => arEdit.follow());
arEdit.open(); // "Edit"
if (arEdit.close()) say("The text you typed is not saved …"); // Done
```

## Tests

- `creator-ar-edit.test.ts`: opening, each failed load and a second try, a
  sheet given up, the close.
- `authoring-settle.test.ts` ("the sheet that edits an item in AR, and what
  ends it"): in the creator's setup, with a Done and a visit's end.
