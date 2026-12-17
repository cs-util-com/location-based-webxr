# check-results.ts

## Purpose

The results file: what it holds, how it survives a reload, and what each result says in plain words.

## Public API

- `MeasuredStep`, `StepResult` (`MicResult`, `SwingsResult`, `LatencyRunResult`), `CheckRun`, `ArFacts`, `DeviceFacts`.
- `createRunStore(storage) -> { runs, add, answer }` - `false` when the browser did not keep it.
- `resultsText(device, runs, now)`, `resultsFileName(now)` - `YYYY-MM-DD-HHMM-theater-check.json`.
- `describeResult(result)` - short sentences. `endedEarly(result)`.
- `knownInputShiftMs(runs)` - from the newest swings that could be read.

## Invariants & assumptions

- The file holds numbers only: no sound, no poses, no device names.
- Every attempt is kept, in order.
- What is stored is checked on load; anything of another shape is dropped. Raise `VERSION` when a result's shape changes.
- Numbers are rounded to a thousandth, except smaller ones.

## Tests

- `check-results.test.ts` - the store with damaged and refused storage, the file's content and name, every sentence.
