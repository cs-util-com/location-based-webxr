# run-plan.ts

## Purpose

How long a live run trains, in one place.

## Public API

- `RUN_STEPS` - steps of the whole run; `FINISH_STEPS` - after "Good enough";
  `SETTLE_STEPS` - how long the picture is worse after splats were added.
- `longerPlan(planned)` - the plan of a finished run that is made sharper, twice as long;
  `REUSE` - how often, how many and until when splats are moved in it.
- `sharpenMs(planned, at, stepMs, renewMs)` - how long that takes from step `at` on, ms: `stepMs` is what
  a step of the first run took, and one of the longer run costs 1.9 times as much; `renewMs` is what
  the renewals of the picture took for each step, and stays as it was. 0 at its end.
- `plannedSteps(search, phoneSteps) -> number` - `RUN_STEPS`, or the number in the
  address where `trainer=phone` takes it. Never throws.

Example: `plannedSteps("?trainer=phone&steps=1000", 1000) === 1000`.

## Invariants & assumptions

- Every piece of a long walk makes the whole plan.
- Measured on one indoor recording with two seeds: the numbers are provisional.
- **Why 15,000:** 27.35 dB on photos it never saw, against 26.22 with 8,000; the picture
  gets better until about 12,000. It is behind the shorter plan until about step 4,900,
  which the finish after "Good enough" makes up for. A phone (Adreno 8xx) trained 40
  steps a second, so the whole run, photos lined up, should end within 15 minutes there;
  that is calculated, not measured.
- After splats were added the picture lost 1.8 dB at once and had it back after
  about 300 steps. A finish of 600 steps gave at most 0.16 dB more than one of 300.
- **Why 30,000 when it is made sharper:** from the finished splat to step 30,000 gave
  1.5 dB more on photos it never saw, in one room and with two seeds, so provisional. A
  step cost 1.9 times as much there, because more splats are drawn.

## Tests

`run-plan.test.ts`; what follows from the numbers in `live-trainer.test.ts` and
`train-loop.test.ts`.
