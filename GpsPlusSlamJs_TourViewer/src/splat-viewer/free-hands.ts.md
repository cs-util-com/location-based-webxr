# free-hands.ts

## Purpose

Fingers, mouse, wheel and keys for moving freely through a splat, off the
walked line, turned into steps of the store.

## Public API

- `attachFreeHands({ view, glide, win, store, shown, leavesAtTouch?, onChange }) ->
FreeHands`:
  - `tick(dt)` - what a held finger or key does, once per frame;
  - `busy()` - a finger is down or a key held; `dispose()`.
- `Shown` - what the hands need to know of the picture.

## What does what

- **`glide`:** a drag looks; held still for 280 ms it glides ahead, faster and
  faster, and still looks. Two fingers move sideways, up and closer.
- **`turn`:** a drag turns the place round what stands in the middle of the
  picture; two fingers move it along with them, or bring it closer.
- **In both** a double tap turns to the tapped thing, goes most of the
  way there and turns the place round it from then on (`turn`); another double tap takes
  another middle. A finger held still for 700 ms glides ahead again (`glide`). The wheel moves ahead, and so does a pinch on a
  trackpad: spread to twice the size, a turned place is twice as close. W A S D and the arrows move and turn, Q and
  E go down and up, Escape goes back to the walk.

- **With `leavesAtTouch`** (on a walk, which has no button for it) a finger, the wheel or a key of its
  own leaves the walk and moves in `glide` from there.

## Invariants & assumptions

- The arrows are a slider's while it has the focus.

- Without `leavesAtTouch` it does nothing while the store's `free` is null.
- When the way changes, by whatever, every finger and key of before is let go.
- Every step stays near the splats (`kept`).

## Example

```ts
const hands = attachFreeHands({ view, glide, win: window, ...rest });
```

## Tests

`free-hands.test.ts` (jsdom).
