# `worker/in-pieces.ts`

**Purpose.** Lets a tap go before work that is under way: a build rests every
250 ms, the search for a geo-event every 100 ms, and one that is no longer wanted
ends there.

## Public API

- `inPieces(steps, { signal, rest, now, pieceMs? }): Promise<T>`: runs the steps
  (`Steps` of `osm-h3`). When a piece has lasted `pieceMs` (`PIECE_MS` when left
  out), it awaits `rest()`
  and then rejects with the signal's reason when that is aborted. An error of
  the build rejects too.

## Invariants & assumptions

- `rest()` must give way to a **macrotask**: messages are not handled between
  two microtasks.
- **An aborted build runs no further step.** The builders behind it keep state
  ([`city-builder.ts`](city-builder.ts.md)), and the request that replaced it
  uses them next.
- **The length of a piece is a trade.** Shorter ones answer a tap sooner and
  slow the whole city down; the numbers are beside `PIECE_MS`.
- A step is not cut, however long it is, and the clock is read between two
  steps. So a tap waits at most `PIECE_MS` plus the longest step: a step that
  starts just before the piece is full still runs to its end.

## Tests

`in-pieces.test.ts`: rests by the clock, a message is handled in a rest, no step
after an abort, errors come out.
