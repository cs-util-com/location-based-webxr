# timing-measures.ts

## Purpose

The two time shifts a recorded take needs: between its sound and its motion, and between a sound the app plays and the moment it is heard.

## Public API

- `MIN_TAKES` (5).
- `summarizeShifts(shiftsMs) -> ShiftSummary | null` - median, spread, whether the takes are `usable` for a correction, and whether one value serves every take at 40, 80 and 120 ms.
- `judgeLatency({ baseMs, outputMs, heardMs }) -> LatencyResult` - the reported, the measured and the used delay.

## Invariants & assumptions

- Fewer than five takes hold at no bound. `usable` means five within 120 ms: a wider spread holds a wrong pair of knock and stop.
- The reported delay is used while the microphone agrees with it within one audio buffer (`baseMs`), or heard nothing. Otherwise the median of what was heard counts.
- A median below 0 or above 800 ms cannot be a delay; one click alone, or clicks more than 120 ms apart, may be paired with a neighbour. Both are `plausible: false` and not used.
- `verified` needs a plausible measurement with the microphone's own lateness taken off.

## Tests

- `timing-measures.test.ts` - the bounds, too few takes, and each source of the delay.
