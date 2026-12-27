# timeline-strip.ts

## Purpose

The strip at the bottom of the screen: a lane for each character, a block for each take, a numbered dot for each pin, and the play head. It draws what it is given and says what the person did to it.

## Public API

- `createStrip(root, asks, loudnessOf?) -> { render, frame, headX }`
  - `asks` - `seek(s, isHeld?)` (a drag tells each step as held and its end once more), `select(takeId)`, `pick(actorId)`, `toggle()`, `playPause()`, `goTo(dot)`, `mute(actorId)`.
  - `loudnessOf(takeId)` - how loud a take is at each second of it, the same function each time; `null` while nobody knows. Asked for only where `hasSound` says so.
  - `render(model)` - draws a `StripModel` (`page-view.ts` makes it).
  - `frame(headS, isPlaying)` - every frame: the play head, the clock and the take that grows.
  - `headX()` - where the play head was in the last frame, px from the left edge of the page.
- `StripModel.look`
  - `thin` - closed; the play head can be moved.
  - `open` - lanes with names; takes and names can be tapped.
  - `still` - shows, but takes no touch.
  - `line` - while a take is made.
  - `desk` - below an open sheet: lanes with names, their sound and their mute buttons.
- `laneColour(place)` - the colour of the lane in that place, 0-based, as a value for CSS.
- `StripModel.lanes[].tap` - what a tap on the name does (`add`, `play`, `select`): its button is called that.
- `LANE_COLOURS` - how many colours the style sheet has for lanes.
- None throws.

## Invariants & assumptions

- **On the `desk` every tap moves the play head**, also one on a take: nothing there takes another character at hand. A tap near the end of a take stays within it, since behind it there is nothing to hear; a tap on a name does nothing. Where not all lanes fit, a finger that goes up or down moves them, and the one of the sheet is in view when it opens.
- **The sound of a take is drawn in its block** where the lanes are open (`sound-shape.ts`), once for each part of it that plays. A muted lane keeps it, paler. A rest that lasts another time than it was recorded is flat, so a cropped word is not drawn as if it were heard.
- A mute button has `aria-pressed` and the same name in both states. It is there for whoever has a take, and at least 44 px high and wide.
- `render` makes all of it anew, but for the box that holds the lanes, and keeps where the lanes were scrolled to and what had the focus.
- **A finger that drags is not lost when the strip is drawn anew**, as it is when a take has been read: the box that holds it never leaves the page. A drag whose end was never told moves nothing at the next touch.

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

- `timeline-strip.test.ts` - tap against slide, a slide under which it is drawn anew, the edges of takes, the thin and the open strip, its length under a finger, blocks in their places, a take that grows, a missing one, names, play and pause, dots and which of them is meant, the sound, when it is worked out and that a cropped word has none, mute buttons, taps under a sheet.
- `playwright-tests/theater-desk.spec.js` - in Chromium, at four sizes with one, three and six lanes: that they, the sheet and the room fit, and that the browser leaves a finger to the strip.
