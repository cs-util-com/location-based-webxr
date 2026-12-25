# room-touch.ts

## Purpose

What one or two fingers on the picture of the room mean: a tap, a drag, or sizing and turning.

## Public API

- `onRoom(area, asks)` - listens to `area` for as long as it exists. Does not throw.
- `RoomAsks` - what it calls:
  - `tap(at)` - a finger that did not move, where it landed.
  - `grab(from) -> boolean` - a finger begins to move; `false`: there is nothing to drag. Then `drag(at)` and once `drop()`.
  - `pinch() -> boolean` - two fingers are down; `false`: there is nothing to size. Then `size(times, turn)`, both since the beginning, `turn` in radians clockwise, and once `pinched()`.
  - `cancel()` - the browser took the finger: nothing was meant.
- `Finger` - a place within `area`, with its size, all in px.

## Invariants & assumptions

- A movement of less than 8 px is a tap.
- Two fingers that size always turn a little, and the other way round. Less than 7 degrees or 4 percent counts as nothing, and is taken off what is more, so that nothing jumps there.
- A second finger ends a drag and makes it count. When one of two is lifted, the other means nothing until it is lifted too.
- The first finger on an empty glass begins anew, also when the browser never said that the last ones went.
- `area` needs `touch-action: none`, or the browser takes the fingers to scroll.

## Example

```ts
onRoom(document.querySelector(".room")!, director.hand);
```

## Tests

- `room-touch.test.ts` - taps, drags, a finger on nothing, one that is taken away, sizing without turning and the other way round, more than half a turn, a second finger during a drag.
