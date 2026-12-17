# timing-measures.ts

## Purpose

The two time shifts a recorded take needs: between its sound and its motion, and between a sound the app plays and the moment it is heard.

## Public API

- `MIN_TAKES` (5).
- `summarizeShifts(shiftsMs) -> ShiftSummary | null` - mean, spread, and whether one value serves every take at 40, 80 and 120 ms.
- `judgeLatency({ baseMs, outputMs, heardMs }) -> LatencyResult` - the reported, the measured and the used delay.

## Invariants & assumptions

- Fewer than five takes hold at no bound.
- The reported delay is used while the microphone agrees with it within one audio buffer (`baseMs`), or heard nothing; `verified` says which. Otherwise the median of what was heard counts.

## Tests

- `timing-measures.test.ts` - the bounds, too few takes, and each source of the delay.
