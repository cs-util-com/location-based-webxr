# creator-selection-slice.ts

## Purpose

The creator's AR selection in the page's store: what a tap in AR picked,
whether the sheet about it is open, what the fingers do with the item, and
which items an action runs on. Every reader (the object list, the sheet, the
fingers' layer, the previews, the ring on the selected object, the station's
line and ring, the place buttons) reads it here, so none keeps a copy that
could fall behind.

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
  - `sheetClosed()`: closes it, or gives up one on its way. An item stays
    selected (its card is there again); a station, which has no card, is let
    go.
  - `radiusPreviewed({ stationId, radiusM })`: a finger tries a radius on
    the station the open sheet is about; null when it is let go. Another
    station's radius is not taken.
  - `fingersReady({ ready })`: the fingers' layer
    (`ar-edit/ar-gesture-layer.ts`) shows, or went. `true` does nothing
    without a selected item (none, or a station) or while the sheet is not closed.
  - `itemHeld({ held })`: a finger began to change the item, or let it go;
    `true` does nothing without the layer.
  - `gestureUsed({ kind })`: a gesture changed an item; its hint is over.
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
- `selectCreatorStationSheet(root)`: the sheet about a station as a
  `CreatorStationSheet` (`{ id, sheet: "opening" | "open", radiusM }`,
  `radiusM` the radius being tried or null); null while it is closed or
  about an item.
- `selectCreatorFingers(root)`: `{ ready, held, used }` (`CreatorFingers`).
  While `ready` the page draws no ring of its own on the item; while `held`
  its card fades.
- `selectCreatorBusy(root)`: what each busy item's card says, by item id:
  its newest action's label.
- Types `CreatorSheet`, `FingerEdit` (`move`, `turn`, `size`, `lift`) and
  `CreatorSelectionState`: `{ selected, sheet, busy, triedRadiusM, fingers }`.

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
- A tried radius never outlives its sheet or its station's selection, so no
  reader shows a radius the tour does not have.
- The fingers' layer and the sheet are never both on, and nothing is held
  once the selection changes, the sheet is asked for or the layer goes.
  `used` lasts as long as the page.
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
  a station's sheet told apart from an item's, its selection let go with the
  sheet, and the radius tried on it;
  the fingers' layer and what it holds let go with the item, for another
  item and for the sheet, and the used gestures kept over the selection;
  two actions of one item, ended in either order; a deleted item and
  unknown ids read as none; no selection action written into a recording
  (a persisted action as the control).
- `creator-selection-slice.property.test.ts`: random sequences of up to
  30 selects (items, stations, unknown ids, clears), deletes and undos
  over a five-item tour; after each step the selector names null or what
  the document holds. Seen red with the document check taken out of the
  selector.
