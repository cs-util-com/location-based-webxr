# live-words.ts

## Purpose

What the live page says, from its state alone.

## Public API

- `mainLine(state)` - the one short text; `sideLine(state)` - a second one or "".

## Invariants & assumptions

- Pure. A long recording is said to be trained in its first part only.

## Tests

`live-slice.test.ts`, and `live-words.test.ts` for the AR measurement.
