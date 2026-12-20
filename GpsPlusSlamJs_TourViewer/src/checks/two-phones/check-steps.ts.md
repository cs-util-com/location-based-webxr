# check-steps.ts

## Purpose

The steps of `two-phones-check.html` in order, every word each one shows, and the choices it offers.

## Public API

- `STEPS`, `Step`, `StepId`.
- `ROLES`, `NETWORKS`, `CHANGES` - what is true for this phone; the values go into the file.
- `CONNECT_QUESTION`, `PROBE_QUESTION` - fixed answers.
- `COUNT_TIMES`, `LOCK_TIMES` - the times to choose from.

## Invariants & assumptions

- One person with two phones and nobody to ask: each step says which phone does what.
- The connect step's instructions depend on the role and on how far it is; they are in `two-phones-check.ts`.
- Android's permission for nearby devices has to be set by hand: a page that lacks it fails without a question.

## Tests

- `two-phones-check.test.ts` goes through every step.
