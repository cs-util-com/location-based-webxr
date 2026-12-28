# canvas-fingers.ts

## Purpose

What fingers and a mouse on the canvas mean.

## Public API

- `createCanvasFingers(work) -> CanvasFingers`: `down`, `move`, `up`, `letGo`, `count`. `work` says what is under a finger and does what is meant: `drag`, `dragEnd`, `pan`, `pinch`, `tap`.

## Invariants & assumptions

- A drag is told the whole way from where the finger landed, also that within which it still could have been a tap.
- A second finger ends a drag at once. What was dragged stays where it is, and one step back takes it away: a point that jumped back would look like a fault. Both fingers zoom from then on; when one leaves, the other pans.
- `letGo()` ends a drag in the same way while the finger stays down, for a step back in the middle of it.
- A third finger does nothing. A finger that the browser takes away counts as lifted.

## Tests

`canvas-fingers.test.ts`.
