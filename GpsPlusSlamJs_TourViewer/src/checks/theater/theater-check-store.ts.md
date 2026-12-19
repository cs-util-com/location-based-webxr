# theater-check-store.ts

## Purpose

The state of `theater-check.html` (Redux): the results so far, the step on screen and what it is doing, with the results mirrored into the browser's storage.

## Public API

- `createTheaterCheckStore(storage)` - the store, filled with what the browser kept.
- `stepShown(id)`, `statusChanged({ text, state })`, `runAdded(run)`, `failureAdded(failure)`, `answered({ step, answer })`.
- `newestRun(state, step)`, `isDone(runs, step)` - its newest run is complete.
- `TheaterCheckState { runs, failures, saved, step, status }`.

## Invariants & assumptions

- Every attempt is kept, in order; an answer belongs to the newest one of its step.
- `status.state` is `busy` exactly while a step runs.
- A change of `runs` or `failures` is written to the storage before `dispatch` returns; `saved` says whether that worked.
- After a reload the page goes on at the first step that is not done.
- Showing another step clears the status.

## Tests

- `theater-check-store.test.ts` - a reload with results, failures and an incomplete run, a storage that refuses, the status of another step. `theater-check.test.ts` covers it through the page.
