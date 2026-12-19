# check-results.ts

## Purpose

The results file: what it holds, how it survives a reload, and what each result says in plain words.

## Public API

- `MeasuredStep`, `StepResult` (`MicResult`, `SwingsResult`, `LatencyRunResult`), `CheckRun`, `Failure`, `Results { runs, failures }`, `ArFacts`, `DeviceFacts`.
- `loadResults(storage)`, `saveResults(storage, results)` - `false` when the browser did not keep them.
- `resultsText(device, results, now)`, `resultsFileName(now)` - `YYYY-MM-DD-HHMM-theater-check.json`.
- `describeResult(result)` - short sentences. `isComplete(result)` - `false` for an interrupted run, for one without a recording, and after a microphone that stopped early. `asksForRepeat(result)` - its sentences ask for another try.
- `knownInputShiftMs(runs)` - from the newest swings with five takes within 120 ms.

## Invariants & assumptions

- A failure holds the step, the time, and the error's name and words.
- The file holds numbers only: no sound, no poses, no device names.
- What is stored is checked on load; a run of another shape, or one the page cannot describe, is dropped and the others stay. Raise `VERSION` when a result's shape changes.
- A microphone or recorder that broke off is named and asks for a repeat.
- Numbers are rounded to a thousandth, except smaller ones.

## Tests

- `check-results.test.ts` - damaged storage, the file's content and name, every sentence.
