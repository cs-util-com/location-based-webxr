# ar-add-list.ts

## Purpose

The list behind "Add" in AR: a sheet over the lower part of the scene with the rows of the desktop editor's add menu.

## Public API

- `createArAddList(host): ArAddList`: puts the closed sheet into `host.root`. `follow()` opens and closes it by the store (`creator-add-slice.ts`).

## Invariants & assumptions

- The rows are `ADD_CHOICES` (`kinds/edit-kinds.ts`) in its order, icons and words. A kind the editor gains is here too.
- A short text's row is a group with a button for each view it can stand in (`SHORT_TEXT_VIEWS`), so one press says both.
- A kind made from a file goes on to the files the tour holds of it (`ar-tour-files.ts`), each with its small picture (`ar-late-pictures.ts`). "Choose a file" stands under the rows, always in sight, and hands over to `ar-bring-file.ts`.
- A small phone shows the kinds in pairs, without their second line, so that every one is in sight at once.
- A press closes the list before it does anything: what follows is said in the panel, which the open list hides.
- The sheet has the class of the editing sheet (`ar-sheet`) for its place, colours and finger sizes; `ar-add-list.css` gives it a height of its own, at most 70 % of what is in sight.
- A tap on it is no XR select.
- The second tap of a double tap presses nothing in the overlay when the first one changed the list: it was meant for what stood there before. The browser says which tap is a second one (`detail`), so no time is set here.
- The files are read from the tour each time the list opens: one that a save left out is gone.

## Example

```ts
const list = createArAddList({ ctx, root, startText, place });
store.subscribe(() => list.follow());
```

## Tests

`ar-add-list.test.ts`; `playwright-tests/ar-add.spec.js` in the real page: its layout at four sizes and what each row places.
