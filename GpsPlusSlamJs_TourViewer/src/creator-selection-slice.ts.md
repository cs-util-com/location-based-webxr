# creator-selection-slice.ts

## Purpose

The creator's AR selection in the page's store: what a tap in AR picked
and whether the sheet about it is open. Every reader of the selection
(the object list, the previews, the ring on the selected object, the
place buttons) reads it here, so none keeps a copy that could fall
behind.

## Public API

- `creatorSelectionReducer`: mounted as `creatorSelection` by
  `createTourViewerStore` (`tour-viewer-session.ts`).
- `creatorSelectionActions`:
  - `selected({ id })`: `id` is an item's id or `station:<id>` (the
    editor's selection format, as `buildInspector` takes it); null clears
    the selection and closes the sheet.
  - `sheetOpened()`: opens the sheet on the selection; nothing while none
    is selected.
  - `sheetClosed()`: closes it, keeping the selection.
- `selectCreatorSelected(root)`: the selection as readers take it; null
  for none and for one the document (`root.tourDocument`) no longer
  holds (an item deleted, a station gone, another tour open).
- `selectCreatorSelectionHeld(root)`: the raw value, whether the document
  holds it or not: for the one reader that drops a stale selection
  (`object-editing.ts`'s render).
- `selectCreatorSheet(root)`: `"open"` only while something the document
  holds is selected.
- Type `CreatorSelectionState`: `{ selected: string | null; sheet:
"closed" | "open" }`.

## Invariants & assumptions

- The selection is checked against the document at every read, so it
  never names an id the document lacks, whatever order selects and
  deletes come in (the property test). The slice cannot see the document
  (another slice), so the check is the selector's.
- The sheet is never open without a selection: clearing closes it, and
  opening it with none does nothing. It is unused until a later step
  opens it.
- Not recorded: no `creatorSelection/*` action is among the page's
  persisted prefixes, so the selection never enters a troubleshooting
  recording's action log.
- The station prefix `station:` is the editor's `STATION_PREFIX`, written
  out here because the import fences keep a top-level module out of
  `editor/`.

## Examples

```ts
store.dispatch(creatorSelectionActions.selected({ id: "pin-1" }));
selectCreatorSelected(store.getState()); // "pin-1", while the tour has it
store.dispatch(creatorSelectionActions.selected({ id: null })); // sheet closes too
```

## Tests

- `creator-selection-slice.test.ts`: nothing selected at the start;
  select, another, clear; a station in the editor's form; the sheet
  opened and closed, kept closed with nothing selected, closed by a
  clear; a deleted item and unknown ids read as none; no selection action
  written into a recording (a persisted action as the control).
- `creator-selection-slice.property.test.ts`: random sequences of up to
  30 selects (items, stations, unknown ids, clears), deletes and undos
  over a five-item tour; after each step the selector names null or what
  the document holds. Seen red with the document check taken out of the
  selector.
