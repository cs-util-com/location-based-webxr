# during-training.ts

## Purpose

Runs something for exactly as long as the splat trainer page trains. The
page's entry (`splat-main.ts`) holds the screen wake lock with it
(the framework's `utils/run-guard.ts`): a computer that goes to sleep, or a phone whose
screen turns off, stops the training.

## Public API

- `duringTraining(store, start) -> dispose`
  - `start()` is called when the state goes from no training stretch
    (`current` null) to one; it returns the function that ends what it
    started, called with a `TrainingEnd`.
  - `dispose()` ends what runs with `left` and stops following the store;
    a second call does nothing.
- `TrainingEnd` - `done` (every stretch is through, a failed last one
  included), `stopped` (the person stopped it), `waiting` (a stretch ended
  while the stop dialog was open, so the next one waits for the answer) or
  `left` (the page went away).

## Invariants

- One stretch following another in the same state change ends nothing, so
  the wake lock is taken once per run.
- `start` and its end always come in pairs, and never overlap.
- It holds no state of the run: only what `start` returned.
- What `start` or its end throws reaches the store's dispatch; neither is
  expected to.

## Example

```ts
const dispose = duringTraining(controller.store, () => {
  const guard = guardRun({ doc: document, wakeLock, log });
  return () => guard.end();
});
```

A sharper version counts as training too; stopped by hand it ends as
`stopped`.

## Tests

`during-training.test.ts`, on the page's real reducer with `guardRun` and a
fake wake lock: taken when training starts and not before, once for several
stretches, again after the page was hidden, and let go after the last
stretch, on stop, while the stop dialog holds the next stretch, when the
last stretch fails, and when the page is left.
