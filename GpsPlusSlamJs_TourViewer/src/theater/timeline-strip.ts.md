# timeline-strip.ts

## Purpose

The strip at the bottom of the screen: a lane for each character, a block for each take, a numbered dot for each pin, and the play head. It draws what it is given and says what the person did to it.

## Public API

- `createStrip(root, asks) -> { render, frame, headX }`
  - `asks` - `seek(s)`, `select(takeId)`, `pick(actorId)`, `toggle()`, `playPause()`, `goTo(dot)`.
  - `render(model)` - draws a `StripModel` (`page-view.ts` makes it).
  - `frame(headS, isPlaying)` - every frame: the play head, the clock and the take that grows.
  - `headX()` - where the play head was in the last frame, px from the left edge of the page.
- `StripModel.look`
  - `thin` - closed; the play head can be moved.
  - `open` - lanes with names; takes and names can be tapped.
  - `still` - shows, but takes no touch.
  - `line` - while a take is made.
- `laneColour(place)` - the colour of the lane in that place, 0-based, as a value for CSS.
- `StripModel.lanes[].tap` - what a tap on the name does (`add`, `play`, `select`): its button is called that.
- `LANE_COLOURS` - how many colours the style sheet has for lanes.
- None throws.

## Invariants & assumptions

- A touch that moves less than 8 px is a tap, any other moves the play head.
- The scale stays the same while a finger drags, so the time under the finger does not run away.
- The colour of a lane goes by its place in the scene, so a character keeps it when others are hidden. The seventh has that of the first.
- It keeps no state of the scene. It never plays or records anything by itself.
- A take whose files are gone is marked as missing and can still be tapped.

- Dots are seen and tapped only while the strip is open. They lie on their takes and may overlap: a tap means the one of its lane that is nearest to the finger. A second tap on the one that the play head is on means the take below it.
- The play head holds on to a dot like to the edge of a take, and is then at exactly its moment.

## Example

```ts
const strip = createStrip(element, asks);
strip.render(stripModel(state));
strip.frame(12.5, true); // every frame
```

## Tests

- `timeline-strip.test.ts` - tap against slide, the edges of takes, the thin and the open strip, its length under a finger, blocks in their places, a take that grows, a missing one, names, play and pause, dots and which of them is meant.
