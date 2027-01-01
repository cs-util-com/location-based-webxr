# walk-time.ts

## Purpose

How long all pieces of a walk take on this device: what the question before it says, and
the minutes while it runs.

## Public API

- `Pace` - ms for each photo before the first step, and for each training step. `GUESS` is a new
  phone's.
- `pieceMs(piece, steps, pace)` - a whole piece; `leftMs(done, steps, pace)` - what is left of
  the one in progress; `minutesOf(ms)` - whole minutes, 1 at least.
- `measured(was, took) -> Pace` - the times after a piece; `was` itself where nothing was
  measured.
- `FEWEST_STEPS` - fewer steps than this say nothing of a device's speed.
- `paceStore(storage) -> { read, write }` - keeps them in the page's storage under
  `splat-live.pace`. Never throws; `read` is null for what is missing or no pace.

Example: `minutesOf(pieceMs({ frames: 300 }, 15000, GUESS)) === 12`.

## Invariants & assumptions

- **The guess:** 12 minutes for a piece of 300 photos and 15,000 steps, as the start page says:
  40 steps a second, measured on one phone, and the rest for the photos, 1.15 s each. The
  second number is what is left over, not a measurement.
- **The minutes follow the work, not the clock.** So they never rise within a piece, and are
  wrong there by as much as the pace is. The pace is measured anew after each piece; only then
  can they jump.
- Photos are counted as the piece's own metres have them. It also trains on some of its
  neighbours', which the measured time contains.
- Time held by Pause or a finger is no training time. A piece whose photos had their places
  already says nothing about lining up, and fewer than 500 steps nothing about a step.

## Tests

`walk-time.test.ts`, `live-slice.property.test.ts` (the time only falls within a piece),
`live-walk.test.ts` (the correction after the first).
