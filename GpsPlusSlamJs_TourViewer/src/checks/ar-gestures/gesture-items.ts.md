# gesture-items.ts

## Purpose

The Redux state of `ar-gestures.html`: the three items' poses and the selected one.

## Public API

- `createGestureItemsStore()`; actions `itemSelected(id | null)`, `selectedEdited(edit)`; types `GestureItemId`, `GestureItemsStore`.

## Invariants & assumptions

- One gesture is one `selectedEdited`. The value while it changes is never in the store; `gesture-stage.ts` holds it.
- Metres east and south of the viewer, who stands at 0, 0 and looks north; heading 180 faces the viewer.
- Nothing is saved.

## Tests

`gesture-items.test.ts`.
