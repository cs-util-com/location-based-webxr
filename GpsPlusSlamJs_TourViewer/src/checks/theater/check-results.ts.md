# check-results.ts

## Purpose

The results file: what it holds, how it survives a reload, and what each result says in plain words.

## Public API

- `MeasuredStep`, `StepResult` (`MicResult`, `SwingsResult`, `LatencyRunResult`), `CheckRun`, `Results { runs, failures }`, `ArFacts`.
- `loadResults(storage)`, `saveResults(storage, results)` - `false` when the browser did not keep them.
- `resultsText(device, results, now)`, `resultsFileName(now)` - `YYYY-MM-DD-HHMM-theater-check.json`.
- `describeRun(run)` - short sentences. `isComplete(run)` - `false` while one of them asks for another try.
- `MIN_SPEAKER_CLICKS`, `IN_EARPHONES` - the limit and the answer that the words of the steps name too.
- `knownInputShiftMs(runs)` - from the newest swings with five takes within 120 ms.

## Invariants & assumptions

- A failure holds the step, the time, and the error's name and words.
- The file holds numbers and the phone's model and browser: no sound, no poses, no names of microphones or earphones.
- What is stored is checked on load; a run of another shape, or one the page cannot describe, is dropped and the others stay. Raise `VERSION` when a result's shape changes.
- A step marked done is not repeated, so everything that measured nothing asks for a repeat:
  - a microphone that ended, was muted or recorded only silence, and a recorder that broke off; the voice, the speaker and the recording are then not judged;
  - a recording that cannot be read;
  - fewer than 6 of the 8 clicks from the phone. For earphones none heard is a valid answer when the browser reports a delay, which is then the result.
- Where a verdict has three limits, the words tell "at all", "at some" and "at none" apart and give the number. Silent holes are told at the middle limit; they ask for no repeat.
- After any answer but "In the earphones" the words say that the delay is not the earphones'.
- Numbers are rounded to a thousandth, except smaller ones.

## Tests

- `check-results.test.ts` - damaged storage, the file's content and name, every sentence.
