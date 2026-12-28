# timeline-strip.ts

## Purpose

The strip at the bottom of the screen: a lane for each character, a block for each take, a numbered dot for each pin, and the play head. It draws what it is given and says what the person did to it.

## Public API

- `createStrip(root, asks, loudnessOf?) -> { render, frame, headX, showReplay }`
  - `asks` - `seek(s, isHeld?)` (a drag tells each step as held and its end once more), `select(takeId)`, `pick(actorId)`, `toggle()`, `playPause()`, `goTo(dot)`, `mute(actorId)`, `hold() -> boolean` (stands still for a finger, and says whether it played), `play(s)` (from exactly there), and `speech`, the part of `speech-editor.ts` that a finger needs.
  - `loudnessOf(takeId)` - how loud a take is at each second of it, the same function each time; `null` while nobody knows. Asked for only where `hasSound` says so.
  - `render(model)` - draws a `StripModel` (`page-view.ts` makes it).
  - `frame(headS, isPlaying)` - every frame: the play head, the clock, the view, and the take that grows.
  - `headX()` - where the play head was in the last frame, px from the left edge of the page; of one that is out of sight, the end of the lanes nearest to it.
  - `showReplay({ spot, from, to })` - this place is played now: it is marked and comes into sight.
- `StripModel.look`
  - `thin` - closed; the play head can be moved.
  - `open` - lanes with names; speeches, takes and names can be tapped.
  - `still` - shows, but takes no touch.
  - `line` - while a take is made.
  - `desk` - below an open sheet, or while tidied pauses are shown: as `open`, but no tap takes a take or a character at hand.
- `StripModel.canEdit` - whether speeches may be moved and cropped now.
- `StripModel.tidied` - the pauses that are shown shorter than they are (`strip-pauses.ts`), `null` for none. No grip is drawn then.
- `laneColour(place)` - the colour of the lane in that place, 0-based, as a value for CSS.
- `StripModel.lanes[].tap` - what a tap on the name does (`add`, `play`, `select`): its button is called that.
- `LANE_COLOURS` - how many colours the style sheet has for lanes.
- None throws.

## Invariants & assumptions

### The open strip: `open` and `desk`, once there is a take

Without a take it is only a list of names.

- **It has a view of its own** (`strip-camera.ts`), from the whole play to 2 s across: two fingers zoom, one slides the lanes, "Whole play" shows all and "Back" returns. Above the lanes is the whole play (`strip-overview.ts`).
- **What a tap means**, in this order:
  - a pin: goes there; once it is there, its take. Of several the one of its lane that is nearest to the finger.
  - a grip or a handle: plays its gap again.
  - a speech: gives it handles and plays from there. **The second tap on the same speech means its take**, as with a pin: a take may have hardly a second without words. Taking hold of a speech lets go of the take at hand, and the other way round, so that only one thing is at hand.
  - a take beside its speeches, or one of which nobody knows what is said: takes it at hand.
  - a place without a take, or the time marks: puts the play head there. It plays on if it played, and stands if it stood: whoever looks for where to go on, or puts a figure somewhere, needs it to stand. Above, in the whole play, a tap always plays.
  - below a sheet a take is no more than its place, and a speech is played by every tap. A tap near the end of a take stays within it, since behind it there is nothing to hear.
  - where speeches cannot be changed they are as their take.
- **A finger that slides** pulls a speech, its grip or a handle, moves the play head on the time marks, and moves the lanes anywhere else (`strip-fingers.ts`, `strip-targets.ts`). Below 12 px a second it moves no speech.
- **Who comes along when a speech is moved** says a switch above the names, in place of the time, while a speech has handles or is held: "Everyone after it", or "Only this character". It is off again when another speech is chosen, or none, so nobody pulls a voice out of its talk by a choice made long ago. While a finger holds the speech it cannot be changed: the speech would jump.
- **Nothing plays while a finger is down**, and what played goes on after it; not when the phone took the finger away. A button does not stop it.
- **After a change it plays from 2 s before the gap**, and that comes into sight. The words below the lanes say which gap it is; a tap on them plays it again.
- The lanes end 18 px before the edge of the screen, which is the phone's; names and mute buttons stand at the left.
- More lanes than fit go up and down with a finger, and the one of an open sheet is in view when it opens.
- While a figure is at hand it is lower, for the room is what counts then: what there is to do stands beside the whole play, the words are gone, and of the lanes that of the figure is seen and a part of the next. So it is on a phone held sideways, too.
- The view, the fingers, the handles and the marked gap are the strip's own, and are gone with another look. What is changed is in the store.
- The play is as long as its last take, or up to the play head. It stays that long while a finger is down.
- A take of which nobody knows what is said in it is drawn as one block, with its sound where there is one.
- A pin stays on its take while that is pulled.

### All looks

- **The sound of a take without speeches is drawn in its block** where the lanes are open (`sound-shape.ts`), once for each part of it that plays. A muted lane keeps it, paler. A rest that lasts another time than it was recorded is flat.
- A mute button has `aria-pressed` and the same name in both states. It is there for whoever has a take, and at least 44 px high and wide.
- `render` makes all of it anew, but for the box that holds the lanes, and keeps where the lanes were scrolled to and what had the focus. In a lane that is found by its actor: two of them may be called alike.
- What `render` makes is in its place at once, by the view of the last frame: the frames of an AR session do not wait for the page, and a block without a place is a jump to the left.
- **A finger that drags is not lost when the strip is drawn anew**, as it is when a take has been read: the box that holds it never leaves the page. A drag whose end was never told moves nothing at the next touch.
- In a thin strip a touch that moves less than 8 px is a tap, any other moves the play head, and the scale stays the same while it does.
- The play head holds on to a pin like to the edge of a take, and is then at exactly its moment.
- The colour of a lane goes by its place in the scene, so a character keeps it when others are hidden. The seventh has that of the first.
- It keeps no state of the scene. It never plays or records anything by itself.
- A take whose files are gone is marked as missing and can still be tapped.
- Pins are seen and tapped only while the strip is open.

## Example

```ts
const strip = createStrip(element, asks);
strip.render(stripModel(state));
strip.frame(12.5, true); // every frame
```

## Tests

- `timeline-strip.test.ts` - tap against slide in every look, a slide under which it is drawn anew, the thin and the open strip, blocks and speeches in their places, a take that grows, a missing one, names, play and pause, pins and which of them is meant, the sound, mute buttons, taps under a sheet, pulls, who comes along, crops, zoom, lanes that go up and down, the old and the new length of tidied pauses, and what plays on after a finger.
- `theater-speeches.test.ts` - in the real page, down to the file.
- `playwright-tests/theater-desk.spec.js` - in Chromium, at four sizes with one lane and with six: that they, the sheet and the room fit, and that the browser leaves a finger to the strip. `theater-speeches.spec.js` - a speech that is moved, and pauses that are tidied, by touch.
