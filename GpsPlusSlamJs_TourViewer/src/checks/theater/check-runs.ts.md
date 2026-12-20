# check-runs.ts

## Purpose

The steps on the real phone: opens the microphone, AR and the speaker, records, and hands what was recorded to the analysis.

## Public API

- `createCheckHardware(overlayRoot) -> CheckHardware` - `prepare()`, `runMic(processing, ui)`, `runSwings(ui)`, `runLatency(inputShiftMs)`, `device()`.
- `RunUi` - the abort signal, `onTick`, `onAnalysing`.

## Invariants & assumptions

- Sound and poses are dropped when a step returns; only its numbers leave.
- The microphone and the speaker are closed on every way out, also when only one of them opened.
- When the page goes out of sight (`visibilitychange` to hidden, `pagehide`) the microphone closes at once, without waiting for AR to end, also when the page went while the browser still asked for it; the run then comes back as one to repeat.
- The microphone opens before AR. When that used up the few seconds a click counts for, the step fails with the words to press again.
- The same sound is recorded in chunks of 250 and of 1000 ms side by side.
- Swings and clicks run without voice processing, which would take both for noise.
- The clicks are played at the uneven times of `run-analysis.ts`.
- The error of a recorder that broke off goes into the result of every step.
- The audio clock moves in steps; its offset to the page's clock is the smallest of 50 readings.
- A browser that refuses the phone's model does not stop the file.
- An `outputLatency` of 0 means the browser does not know it.

## Tests

- `check-runs.test.ts` - the microphone closes when the speaker fails, a page that goes out of sight, tones that fail, a click that has run out, and a refused model.
- The runs themselves need a real microphone, speaker and AR. The parts they join have their own tests; `theater-check.test.ts` covers the page with this module replaced.
