# `test-utils/settle.ts`

## Purpose

Plays the app for tests of `allocate/`: asks an allocation, brings the spots it
says are missing, asks again.

## Public API

- `settle(allocation, spotsIn, fields)`: the answers of the fields, and the
  spots that had to be brought.
- `settledPromise(allocation, spotsIn, field, kind)`: the promise around a field.
  Throws when the rules promise none of that kind.
- `spotsOn(setup, ground)`: gives spots that were found on the ground. Throws
  when the ground is not known.
- `inventedSpots(setup, { seed, forbidden })`: gives spots in the fields of
  `square-fields.ts` without a look at any ground, circles and squares.

## Invariants & assumptions

- **One round is enough.** An answer names everything it needs at once. A second
  "undecided", or a field that was brought already, throws, so every test that
  uses this file checks it.
- Invented spots exist because finding real ones takes some milliseconds per
  field, and a property test of the two passes needs hundreds of fields per run.
  They come from the same row of numbers as real ones, so a changed name or
  share acts on them in the same way.
- Test-only: not part of the package build.

## Tests

Used by the tests in `allocate/`.
