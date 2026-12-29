# round-loop.ts

## Purpose

The training loop of one round.

## Public API

- `runRound(steps, until, deps) -> Promise<RoundSpeed>` - rejects with what a step
  or a renewal threw.
- `Stillness` - `set(moving)`, `still()`; the loop waits while the view moves.
- `renewSpacing(tookS, stepsPerS)` - steps until the next renewal.

## Invariants & assumptions

- **While the view moves no step is made.** A step takes 34 to 86 ms on the phone
  measured, longer than a picture may; a small share would be a stutter each time.
  At most two batches of about 60 ms are still under way when a finger comes down.
- The view is renewed every 500 steps, or less often so that renewals take at
  most a quarter of the time. PROVISIONAL, not measured on a phone. A renewal waits
  for the view to rest; that wait does not count as time it takes.
- Renewals and pauses do not count in the steps a second at rest.
- `tend` runs between two batches: the one place that may add, move or remove
  splats.

## Tests

`round-loop.test.ts`.
