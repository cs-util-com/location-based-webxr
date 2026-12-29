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

`stillness.pace(0)` holds independently of view movement. Invalid shares outside the finite range 0 to 1 are ignored. Fractional shares drain previous work, time a single batch through completion and wait for its duration times `(1 - share) / share` using `deps.wait` or a timer. Full speed is the default two-batch pipeline. The share approximates batch load and excludes scoring and renewal costs.

## Tests

`round-loop.test.ts`, `round-loop.property.test.ts` (`renewSpacing`).
