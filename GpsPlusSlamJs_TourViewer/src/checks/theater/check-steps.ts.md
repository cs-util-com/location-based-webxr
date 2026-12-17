# check-steps.ts

## Purpose

The steps of the check page in order, and every word each one shows.

## Public API

- `STEPS`, `Step`, `StepId`.

## Invariants & assumptions

- The order puts the largest risk first: voice and motion together, then the shift between them, then the delays.
- Every step can be repeated alone. Only the wired earphones are optional.
- A question's answer goes into the file as it is written here.

## Tests

- `theater-check.test.ts` goes through all of them.
