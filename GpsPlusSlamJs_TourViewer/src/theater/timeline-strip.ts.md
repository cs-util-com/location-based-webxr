# timeline-strip.ts

## Purpose

The strip at the bottom of the screen: a lane for each character, a block for each take, and the play head. It draws what it is given and says what the person did to it.

## Public API

- `createStrip(root, asks) -> { render, frame }`
  - `asks` - `seek(s)`, `select(takeId)`, `pick(actorId)`, `toggle()`, `playPause()`.
  - `render(model)` - draws a `StripModel` (`page-view.ts` makes it).
  - `frame(headS, isPlaying)` - every frame: the play head, the clock and the take that grows.
- `StripModel.look`
  - `thin` - closed; the play head can be moved.
  - `open` - lanes with names; takes and names can be tapped.
  - `still` - shows, but takes no touch.
  - `line` - while a take is made.
- None throws.

## Invariants & assumptions

- A touch that moves less than 8 px is a tap, any other moves the play head.
- The scale stays the same while a finger drags, so the time under the finger does not run away.
- It keeps no state of the scene. It never plays or records anything by itself.
- A take whose files are gone is marked as missing and can still be tapped.

## Example

```ts
const strip = createStrip(element, asks);
strip.render(stripModel(state));
strip.frame(12.5, true); // every frame
```

## Tests

- `timeline-strip.test.ts` - tap against slide, the edges of takes, the thin and the open strip, its length under a finger, blocks in their places, a take that grows, a missing one, names, play and pause.
