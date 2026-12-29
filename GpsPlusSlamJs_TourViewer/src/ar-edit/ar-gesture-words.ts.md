# ar-gesture-words.ts

## Purpose

The words the fingers' gestures show over the camera: the value that changes, and a hint for a gesture nobody made yet. Shared by the creator's page and `ar-gestures.html`.

## Public API

- `valueText(kind, view, from, now)`: a move says how far the item is from the viewer, a size and a height say their metres, a turn the degrees since `from`. An item in the ground says how deep ("20 cm in the ground").
- `ItemAbilities`, `hasEdit(item, kind)`: whether the item has what a gesture changes. Every item can be moved.
- `GESTURE_HINTS`, `nextHint(item, used)`: the hint of the first gesture the item has and that is not in `used`; `""` once all were used. The height's hint names the ground only for an item that can be pushed into it (`sinks`).

## Invariants & assumptions

- One hint at a time: more lines would cover the scene the creator works on.
- A hint never names a gesture the item does not have.

## Tests

`ar-gesture-words.test.ts`.
