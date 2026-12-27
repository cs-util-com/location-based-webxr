# strip-overview.ts

## Purpose

The whole play above the lanes of the open strip, and in it the window that the lanes show.

## Public API

- `createOverview(camera, on) -> Overview` - `element` is to be put on the page.
  - `on` - `down()` when a finger comes, `play(s)` for a tap, `rest(isTaken)` when the finger is gone and has only moved the window; `isTaken`: the phone took it away; `isBusy()`: a finger is on the lanes, and none is taken here.
  - `draw(lanes, play)` - a row for each of `lanes`, with its takes pale and its speeches on them. Again whenever one of them, or the length of the play, is another.
  - `frame(headS)` - every frame: the window and the play head.
  - `isDown()`, `reset()` - whether a finger is on it, and that none is any more.
- None throws.

## Invariants & assumptions

- A finger in the window slides it, one at an end pulls that end while the other one stays, and one beside it brings the window along.
- **A tap plays from there**, inside of the window as well. The window follows the play head and is not moved by the tap itself.
- The window is never drawn narrower than 36 px, so that both ends can be taken: what it shows may be less.
- One finger at a time: another one is ignored, and the lanes hear none while `isDown()`.
- It is hidden from screen readers: the lanes below say the same.

## Example

```ts
const overview = createOverview(camera, { down, play, rest, isBusy });
overview.draw(lanes, editor.play());
```

## Tests

- `strip-overview.test.ts` - the window slid and pulled, its least width, a tap, a second finger, and what is drawn.
