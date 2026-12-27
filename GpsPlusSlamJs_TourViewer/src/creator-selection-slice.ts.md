# creator-selection-slice.ts

## Purpose

The creator's AR selection in the page's store: what a tap in AR picked,
whether the sheet about it is open, and which items an action runs on.
Every reader of the selection (the object list, the sheet, the previews,
the ring on the selected object, the place buttons) reads it here, so none
keeps a copy that could fall behind.

## Public API

- `creatorSelectionReducer`: mounted as `creatorSelection` by
  `createTourViewerStore` (`tour-viewer-session.ts`).
- `creatorSelectionActions`:
  - `selected({ id })`: `id` is an item's id or `station:<id>` (the
    editor's selection format, as `buildInspector` takes it); null clears
    the selection and closes the sheet. Another item closes a sheet that is
    still `opening`: "Edit" was pressed for the item before.
  - `sheetOpening()`: "Edit" was pressed; the sheet waits for its code.
    Nothing without a selection, nor for an open sheet.
  - `sheetOpened()`: the code is there. Only an `opening` sheet opens: one
    given up meanwhile stays closed.
  - `sheetClosed()`: closes it, keeping the selection.
  - `busyStarted({ key, id, label })`, `busyEnded({ key })`: an action runs
    on the item `id`; `key` tells apart the actions of one item.
  - `busyCleared()`: the tour closed or the visit ended.
- `selectCreatorSelected(root)`: the selection as readers take it; null
  for none and for one the document (`root.tourDocument`) no longer
  holds (an item deleted, a station gone, another tour open).
- `selectCreatorSelectionHeld(root)`: the raw value, whether the document
  holds it or not: for the one reader that drops a stale selection
  (`object-editing.ts`'s render).
- `selectCreatorSheet(root)`: `"closed"`, `"opening"` or `"open"`;
  `"closed"` whenever nothing the document holds is selected.
- `selectCreatorBusy(root)`: what each busy item's card says, by item id:
  its newest action's label.
- Types `CreatorSheet` and `CreatorSelectionState`: `{ selected, sheet,
busy }`.

## Invariants & assumptions

- The selection is checked against the document at every read, so it
  never names an id the document lacks, whatever order selects and
  deletes come in (the property test). The slice cannot see the document
  (another slice), so the check is the selector's.
- The sheet is never open without a selection: clearing closes it, and
  opening it with none does nothing. Another item's selection leaves an
  open sheet open: it follows.
- Nothing here closes the sheet for a Finish or a visit's end: what is
  typed has to be written first (`creator-ar-edit.ts`).
- An item is busy until all of its actions ended, whichever ended first.
- Not recorded: no `creatorSelection/*` action is among the page's
  persisted prefixes, so the selection never enters a troubleshooting
  recording's action log.
- A station's selection starts with `STATION_PREFIX` (`station-key.ts`),
  the editor's too.

## Examples

```ts
store.dispatch(creatorSelectionActions.selected({ id: "pin-1" }));
selectCreatorSelected(store.getState()); // "pin-1", while the tour has it
store.dispatch(creatorSelectionActions.sheetOpening());
await theSheetsCode;
store.dispatch(creatorSelectionActions.sheetOpened());
store.dispatch(creatorSelectionActions.selected({ id: null })); // sheet closes too
```

## Tests

- `creator-selection-slice.test.ts`: nothing selected at the start;
  select, another, clear; a station in the editor's form; the sheet
  opened and closed, given up while its code loads (by a clear, another
  item or a close), kept open for another
  item, kept closed with nothing selected, closed by a clear;
  two actions of one item, ended in either order; a deleted item and
  unknown ids read as none; no selection action written into a recording
  (a persisted action as the control).
- `creator-selection-slice.property.test.ts`: random sequences of up to
  30 selects (items, stations, unknown ids, clears), deletes and undos
  over a five-item tour; after each step the selector names null or what
  the document holds. Seen red with the document check taken out of the
  selector.
