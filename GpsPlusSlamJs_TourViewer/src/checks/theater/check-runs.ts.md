# check-runs.ts

## Purpose

The steps on the real phone: opens the microphone, AR and the speaker, records, and hands what was recorded to the analysis.

## Public API

- `createCheckHardware(overlayRoot) -> CheckHardware` - `prepare()`, `runMic(processing, ui)`, `runSwings(ui)`, `runLatency(inputShiftMs)`, `device()`.
- `RunUi` - the abort signal, `onTick`, `onAnalysing`.

## Invariants & assumptions

- Sound and poses are dropped when a step returns; only its numbers leave.
- The microphone and the speaker are closed on every way out.
- The same sound is recorded in chunks of 250 and of 1000 ms side by side.
- Swings and clicks run without voice processing, which would take both for noise.
- The audio clock moves in steps; its offset to the page's clock is the smallest of 50 readings.
- An `outputLatency` of 0 means the browser does not know it.

## Tests

- Needs a real microphone, speaker and AR, so no unit test. The parts it joins have theirs; `theater-check.test.ts` covers the page with this module replaced.
