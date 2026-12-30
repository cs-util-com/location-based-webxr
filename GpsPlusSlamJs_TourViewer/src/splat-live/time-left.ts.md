# time-left.ts

## Purpose

The minutes shown while the photos are lined up and while the splat is trained, of a run of
one piece. Of several it is `walk-time.ts`.

## Public API

- `nextTimeLeft(was, { ms, done }) -> TimeLeft` - `ms` worked so far, `done` 0 to 1.
  `minutes` is a whole number, 1 at least, or null. Never throws.
- `NO_TIME` - where each piece of work begins.

Example: `left = nextTimeLeft(left, { ms: 61_000, done: 0.1 })`.

## Invariants & assumptions

- `ms` counts work only: the caller leaves out Pause and the finger's rests.
- The speed is that of the last 60 s of work; no number before 10 s of it.
- At a steady speed the number goes down by one a minute. It goes up only when it is
  short by more than half a minute, or by a tenth of a long time.
- It knows nothing of what comes: the steps on full-size photos, later in the run,
  are slower than the small ones before, so the number can rise once there.

## Tests

`time-left.test.ts`, `time-left.property.test.ts`.
