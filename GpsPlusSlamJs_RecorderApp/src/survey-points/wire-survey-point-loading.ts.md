# `survey-points/wire-survey-point-loading.ts`

## Purpose

Loads the official boundary points around the user while a recording runs, and puts them into the `surveyPoints` slice.

## Public API

- `wireSurveyPointLoading({ store, sources, fetchImpl, now }) -> dispose`: watches the store until `dispose` is called, which also ends a running request. Never throws into a dispatch.
  - `fetchImpl` must be callable as a plain function: `(...args) => fetch(...args)`.
  - `now` is epoch ms, for the pause between attempts.

## When a request is made

- **Trigger:** a new fix in the store with an accuracy of 100 m or better, while `recording.isRecording` is true. A fix without an accuracy does not count.
- **What is asked for:** the box of the fix's cell (`request-cell.ts`), never the position.
- **Once per cell.** The next request needs a fix more than 25 m outside the cell.
- **Outside every source's bounds** nothing is asked; the slice says `uncovered`.
- **After a failure** at most three attempts per cell, at least 60 s apart, each started by a fix.

## What ends a request

- A new cell, a fix outside every source's bounds, the end of the recording, the reset for a new recording, and `dispose`. A late answer is dropped.
- **30 s for all requests of a cell together,** reading the bodies included. That counts as a failure. The limit holds even when a source ignores the abort signal.

## Invariants and assumptions

- **Only `surveyPoints/` actions are dispatched.** No code here writes into `gpsData` or `refPoints`.
- **Each recording starts empty:** the loader is attached through `followRecordings`, and the slice is not kept on the reset.
- **The log names the kind of fault only:** never the box, the cell, the address or a position, because the log becomes part of the recording. A foreign error's message is not logged, since it can hold the address.
- **No unhandled rejection:** a store subscriber that throws at one of the loader's actions ends in the log, and at the start of a load also as a failed load.
- **The time limit is a single value,** provisional until it was tried outdoors.

## Example

```ts
const dispose = wireSurveyPointLoading({
  store,
  sources: [createNwSurveyPointSource()],
  fetchImpl: (...args) => fetch(...args),
  now: Date.now,
});
```

## Tests

- `wire-survey-point-loading.test.ts`: the trigger, one load per cell, equal addresses from every corner of a cell, the time limit in each stage, broken answers, the retries, every way a request ends, the log, and that nothing else in the store changes.
