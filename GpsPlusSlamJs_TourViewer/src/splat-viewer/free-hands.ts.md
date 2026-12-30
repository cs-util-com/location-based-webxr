# free-hands.ts

## Purpose

Fingers, mouse, wheel and keys for moving freely through a splat, off the
walked line, turned into steps of the store.

## Public API

- `attachFreeHands({ view, stick, glide, win, store, shown, turnAtTap?, leavesAtTouch?, onChange }) ->
FreeHands`:
  - `start()` - leaves the walk at the view in the picture; `choose(way)`;
  - `tick(dt)` - what a held stick, finger or key does, once per frame;
  - `busy()` - a finger is down or a key held; `dispose()`.
- `Shown` - what the hands need to know of the picture.

## What does what

- **`thumbs`:** a thumb that comes down on the left half has a stick there and
  moves; any other looks. Both work at once.
- **`glide`:** a drag looks; held still for 280 ms it glides ahead, faster and
  faster, and still looks. Two fingers move sideways, up and closer.
- **`turn`:** a drag turns the place round what stands in the middle of the
  picture; two fingers move it along with them, or bring it closer.
- **In all three** a double tap turns to the tapped thing and goes most of the
  way there. The wheel moves ahead, and so does a pinch on a
  trackpad: spread to twice the size, a turned place is twice as close. W A S D and the arrows move and turn, Q and
  E go down and up, Escape goes back to the walk.

- **With `turnAtTap`** (a page without a choice of ways) a double tap in `glide` also
  changes to `turn`, so that the next drags go round what was tapped. Another double tap
  takes another middle. A finger held still for 700 ms glides ahead again, in `glide`.

- **With `leavesAtTouch`** (a page without a button for it) a finger, the wheel or a key of its
  own leaves the walk and moves in `glide` from there.

## Invariants & assumptions

- The arrows are a slider's while it has the focus.

- It does nothing while the store's `free` is null, as `viewer-hands.ts` does
  nothing while it is not. Both listen on the same picture.
- When the way changes, by whatever, every finger and key of before is let go.
- A mouse has no thumbs: in `thumbs` it looks, and the keys move.
- Every step stays near the splats (`kept`).

## Example

```ts
const free = attachFreeHands({ view, stick, glide, win: window, ...rest });
free.start();
```

## Tests

`free-hands.test.ts` (jsdom), `playwright-tests/splat-viewer.spec.js`.
