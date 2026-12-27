# `story.ts`

**Purpose:** what happens in the park from one moment to the next. It draws
nothing.

## Public API

- `enter(name)`: starts a scene; the camera and the person move over from where
  they are. `startInPlace()` leaves that move out.
- `tick(dt)`: goes on by `dt` seconds.
- `touch()`: the reader takes over and the scene stops walking by itself.
  `hold(isHeld)`, `target`, `stray`, `isSnapping` and `scanned` are the reader's
  to change.
- `facts()`, `isOver`, `isNearGlass`, `walked`, `few`, `toLocal(p)`: what the
  picture and the captions ask for.
- `isAtRest`: nothing moves until the reader does something. `beat`: the beat of
  the ring around the person, which ends before that.
- `easeOver(dt)`: the part of a glide that is done after `dt`. `TRUE_TURN`: how
  the phone's frame really lies.

## Invariants & assumptions

- **The fit is not told the truth:** it sees only the readings and the phone's
  own track.
- The same scene with the same steps in time gives the same readings.
- The person never stands in a wall or in the pond; they slide along it. Where
  that leads no closer, `target` becomes null, unless the person is held.
- A scene stays awake for 12 s; one with readings by the clock never rests.
- Call `tick` with at most 0.05 s, as `main.ts` does.

## Example

```ts
story.enter("still");
story.tick(1 / 60);
```

## Tests

`story.test.ts`: every scene ends where its caption says, and what the reader
can do.
