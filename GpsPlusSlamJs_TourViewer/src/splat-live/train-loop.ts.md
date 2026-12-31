# train-loop.ts

## Purpose

The training loop of a run.

## Public API

- `train(steps, deps) -> Promise<RunSpeed>` - rejects with what a step
  or a renewal threw.
- `Stillness` - `move(moving)`, `pause(paused)`, `pace(share)`, `still()`: three reasons to
  rest. Each holds alone, and ending one never ends another.
- `renewSpacing(tookS, stepsPerS)` - steps until the next renewal.

## Invariants & assumptions

- **While the view moves no step is made.** A step takes 34 to 86 ms on the phone
  measured, longer than a picture may; a small share would be a stutter each time.
  At most two batches of about 60 ms are still under way when a finger comes down.
- The view is renewed every 500 steps, or less often so that renewals take at
  most a quarter of the time. PROVISIONAL, not measured on a phone. A renewal waits
  for the view to rest; that wait does not count as time it takes.
- No renewal within 300 steps after `tend` said that splats were added.
- `deps.until()` is asked again for every batch: the end may come closer.
- Renewals and rests do not count in the steps a second at rest. `renewedS` is what the renewals took,
  without a look round in them.
- `tend` runs between two batches: the one place that may add, move or remove
  splats.

`stillness.pace(0)` holds all work. Invalid shares outside the finite range 0 to 1 are ignored. Fractional shares drain previous work, time a single batch through completion and wait for its duration times `(1 - share) / share` using `deps.wait` or a timer. Full speed is the default two-batch pipeline. The share approximates batch load and excludes scoring and renewal costs.

## Tests

`train-loop.test.ts`, `train-loop.property.test.ts` (`renewSpacing`, `Stillness`).
