# strip-camera.ts

## Purpose

The view of the open strip as it moves: by hand, sliding on after a finger lets go, softly to a place, and along with the play head. It knows no page and no finger; the arithmetic is in `strip-view.ts`.

## Public API

- `createStripCamera(isCalm) -> StripCamera` - `isCalm()` says whether nothing may move by itself (reduced motion).
  - `fit(totalS, wide)` - how long the play is and how wide the lanes are; in every frame. A width of 0 is ignored: the strip is hidden.
  - `view()`, `room()`, `x(s)`, `s(x)` - what is seen, and seconds to px and back.
  - `look(view)` - by hand. `slide(speed)` - the finger has gone. `stop()` - a finger comes; gives whether it caught a slide.
  - `follow()` - the lanes go along with the head again. `show(from, to)` - moves softly to both seconds.
  - `toggleWhole()`, `isWhole()` - all of the play, and back to what was seen before.
  - `frame(dt, headS, isPlaying, isHeld)` - in every frame.
- None throws.

## Invariants & assumptions

- It begins with about 10 s across, or with all of a shorter play. On another width as many seconds are seen as before, also after "Back", and a move that is under way still gets where it was going.
- **The lanes go along with the head only while nobody has moved them**: from 0.6 of the width on, and back to a head that is out of sight. After `look`, `show` or `toggleWhole` they stay until `follow`.
- What a hand has moved has no "Back": the view before "Whole play" is forgotten.
- A play counts as at least 2 s long, so that there is something to show.

## Example

```ts
camera.fit(sceneLengthS(takes), lanes.clientWidth);
camera.frame(dt, headS, isPlaying, false);
```

## Tests

- `strip-camera.test.ts` - the first view, another width with its way back, going along with the head, sliding on and caught, the whole play and back, and a gap that comes into sight.
