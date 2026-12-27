# strip-view.ts

## Purpose

Which part of a play the open strip shows, and what two fingers, a slide and a changed gap do to that. Pure; the rules of the prototype `public/prototypes/theater-timeline-2/` (variant B).

## Public API

- `View` - `{ start, perS }`: the second at the left edge, and how many px a second is wide. `Room` - `{ totalS, wide }`: how long the play is, and how many px the lanes are wide.
- `limitsOf(room) -> { least, most }` - from the whole play, with a little room behind its end, to `MOST_S` (2 s) across.
- `clampView(view, room)` - the nearest view that is allowed.
- `pinch(view, was, is, room)` - two fingers went from one pair of places to another.
- `wholeView(room)` - all of it.
- `ticks(perS) -> { stepS, minorS }` - which time marks fit.
- `glide(speed, dt) -> { way, speed }` - a slide after the finger has gone.
- `showBoth(view, from, to, room)` - moves as little as needed to show both seconds; if both do not fit, `to`.
- `windowView(from, to, isLeft, room)` - the view of these seconds, never less than 2 s: what pulling one end of the overview's window asks for.
- `EDIT_PX` - 12 px: where a second is narrower, a finger only looks around. `nearS(view)` - how near a pull is drawn to the natural gap: 9 px, at most 0.12 s.
- None throws. `room.totalS` and `room.wide` have to be above 0: `timeline-strip.ts` sees to that.

## Invariants & assumptions

- **The time between two fingers stays between them**, also when the size has reached its limit; only an end of the play can move it.
- Fingers nearer than 24 px count as 24 px apart.
- A view that was clamped is not changed by clamping it again.
- How far a slide goes does not hang on how many frames it is drawn in.

## Example

```ts
view = pinch(view, { x: 90, apart: 100 }, { x: 95, apart: 180 }, room);
```

## Tests

- `strip-view.property.test.ts` - zoom about a point, the limits, time marks for a play of up to an hour, sliding on, what is moved to show a gap, the overview's window, and how near a pull is drawn.
