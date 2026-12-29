# run-plan.ts

## Purpose

How long a live run trains, in one place.

## Public API

- `RUN_STEPS` - steps of the whole run; `FINISH_STEPS` - after "Good enough";
  `SETTLE_STEPS` - how long the picture is worse after splats were added.
- `plannedSteps(search, phoneSteps) -> number` - `RUN_STEPS`, or the number in the
  address where `trainer=phone` takes it. Never throws.

Example: `plannedSteps("?trainer=phone&steps=1000", 1000) === 1000`.

## Invariants & assumptions

- Measured on one indoor recording with one seed: the numbers are provisional.
- After splats were added the picture lost 1.8 dB at once and had it back after
  about 300 steps. A finish of 600 steps gave at most 0.16 dB more than one of 300.

## Tests

`run-plan.test.ts`; what follows from the numbers in `live-trainer.test.ts` and
`train-loop.test.ts`.
