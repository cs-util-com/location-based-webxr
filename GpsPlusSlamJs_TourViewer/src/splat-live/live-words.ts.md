# live-words.ts

## Purpose

What the live page says, from its state alone.

## Public API

- `mainLine(state)` - the one short text; `sideLine(state)` - a second one or "".

## Invariants & assumptions

- Pure. Why training stopped comes before anything about AR. A long recording is said to be trained in its first part only, except
  while the photos are lined up: then the second line says why one waits.

## Tests

`live-slice.test.ts`, and `live-words.test.ts` for the AR measurement and
the wait while the photos are lined up.
