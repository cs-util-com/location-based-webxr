# creator-add-slice.ts

## Purpose

The creator's "Add" in AR in the page's store: whether its list is open, whose files it shows, and whether a chosen file is being read; and the texts whose item was not made. The button (`creator-ar-add.ts`) and the list (`ar-edit/ar-add-list.ts`) read it here.

## Public API

- `creatorAddReducer`: mounted as `creatorAdd` by `createTourViewerStore` (`tour-viewer-session.ts`).
- `creatorAddActions`:
  - `listOpening()`: "Add" was pressed; the list waits for its code. Nothing for a list that is open.
  - `listOpened()`: the code is there. Only an `opening` list opens: one given up meanwhile stays closed.
  - `listClosed()`: the list goes; the next one starts at the kinds.
  - `filesShown({ kind })`: the open list goes on to the files for `kind`, or back to the kinds (null).
  - `fileReading()`, `fileRead()`: a file that was chosen is being read into the tour, and is no more. The list may be closed meanwhile.
  - `textNotMade({ text, about })`: a short text waited for the draft question and was not made. Its words join `unmade`.
  - `textGivenBack()`: the first of `unmade` stands in the form again (`creator-placement.ts`).
- `selectCreatorAddList(root)`: `closed`, `opening` or `open`.

## Invariants & assumptions

- Any selection (`creatorSelection/selected`, also of nothing) closes the list: a tap on the scene leaves it, and an item that was just placed is selected, so the two sheets never stand over each other.
- `unmade` is empty once a tour opens or closes: words written for one tour have no place in the next one's form.
- Not recorded, as the selection is not.

## Example

```ts
store.dispatch(creatorAddActions.listOpening());
if (selectCreatorAddList(store.getState()) === "opening")
  button.disabled = true;
```

## Tests

`creator-add-slice.test.ts`: opening, giving up, and a tap on the scene. `unmade` through the page: `creator-setup.test.ts`.
