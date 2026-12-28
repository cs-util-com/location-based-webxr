# creator-add-slice.ts

## Purpose

The creator's "Add" in AR in the page's store: whether its list is open. The button (`creator-ar-add.ts`) and the list (`ar-edit/ar-add-list.ts`) read it here.

## Public API

- `creatorAddReducer`: mounted as `creatorAdd` by `createTourViewerStore` (`tour-viewer-session.ts`).
- `creatorAddActions`:
  - `listOpening()`: "Add" was pressed; the list waits for its code. Nothing for a list that is open.
  - `listOpened()`: the code is there. Only an `opening` list opens: one given up meanwhile stays closed.
  - `listClosed()`: the list goes.
- `selectCreatorAddList(root)`: `closed`, `opening` or `open`.

## Invariants & assumptions

- Any selection (`creatorSelection/selected`, also of nothing) closes the list: a tap on the scene leaves it, and an item that was just placed is selected, so the two sheets never stand over each other.
- Not recorded, as the selection is not.

## Example

```ts
store.dispatch(creatorAddActions.listOpening());
if (selectCreatorAddList(store.getState()) === "opening")
  button.disabled = true;
```

## Tests

`creator-add-slice.test.ts`: opening, giving up, and a tap on the scene.
