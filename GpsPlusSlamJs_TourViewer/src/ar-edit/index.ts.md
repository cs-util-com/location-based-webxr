# index.ts

## Purpose

The entry of the AR page's late part. Everything that edits an item in the
scene is reached through it, and it is reached only by the `import()` in
`../ar-edit-loader.ts`: it brings the desktop editor's inspector along,
which a visitor never needs and a creator needs only once an item is selected in AR.

## Public API

- `createArAddList(host)` - `ar-add-list.ts`'s.
- `createArGestureLayer(host)` - `ar-gesture-layer.ts`'s.
- `createArSheet(host)` - `ar-sheet.ts`'s. What the page may call is the
  type `ArEditPart` in `../ar-gesture-host.ts`.

## Invariants & assumptions

- A module at the top of `src/` takes its types from `ar-gesture-host.ts`,
  never from this folder (`config/.dependency-cruiser.cjs`).
- What the folder may bring along is limited: no 3D editor, no map, no
  editor page, no docks (the same config, and the bundle's own test).

## Tests

`../app-bundle.test.ts` measures the part and reads its modules.
