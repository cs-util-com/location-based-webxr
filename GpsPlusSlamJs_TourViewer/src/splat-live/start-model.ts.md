# start-model.ts

## Purpose

The splats a live run begins with.

## Public API

- `startModel(job, images, { discs, bend? }) -> { data, n, radius, discs }`.
  Throws when there is nothing to start from.

## Invariants & assumptions

- With discs: the discs, then the library's splats for the far shell. When there
  are more than `maxSplats` (without one: than the 600,000 the trainer takes), the discs are thinned evenly.
- Without discs, or without usable depth: the library's own start, thinned evenly
  to `maxSplats` too. Cut at the end, it would lose the far shell.
- `radius`, which the step sizes hang on, comes from the same points either way.
- `clonesOf` repeats the rule of Splat.js's `Session.seed`.

## Tests

`start-model.test.ts` (the most splats), `live-trainer.test.ts` (both starts).
