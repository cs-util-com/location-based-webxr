# theater-check-results.ts

## Purpose

Results of the voice and motion check's steps for its tests, made by the real analysis where that is cheap.

## Public API

- `micResult()`, `swingsResult(shiftsMs)` (`null`: a swing that could not be read), `latencyResult()`.
- `run(step, result) -> CheckRun` - without an answer.

## Invariants & assumptions

- Synthetic numbers; used by tests only.

## Tests

- Used by `check-results.test.ts` and `theater-check.test.ts` in `src/checks/theater/`.
