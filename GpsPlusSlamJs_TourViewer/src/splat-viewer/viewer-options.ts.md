# viewer-options.ts

## Purpose

How many stretches of a saved splat are held at once, from the page's address.

## Public API

- `keptStretches(search, phone) -> number` - `?stretches=N`, a whole number from 1.
  Absent or anything else: 2 on a phone, 5 on a computer (`near-stretches.ts`).

## Tests

`viewer-options.test.ts`.
