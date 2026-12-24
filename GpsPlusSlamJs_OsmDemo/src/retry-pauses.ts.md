# `retry-pauses.ts`

## Purpose

The one rule for asking again, without a move of the user, for map data that
did not come.

## Public API

- `RETRY_PAUSES_MS`: 30 s, 60 s, 120 s, the pause before each further try.
  Their count is the number of further tries.

## Invariants & assumptions

- Used by the neighbour cells ([`worker/ring-prefetch.ts`](./worker/ring-prefetch.ts.md))
  and by the ground's heights ([`terrain-cycle.ts`](./terrain-cycle.ts.md)).
- Only the pauses are shared. The ring counts tries per cell and waits for
  running updates, the heights are one load that a move replaces.
- The library's `backoffDelayMs` does not fit: it spreads the tries of one
  request over seconds, starting at zero, for a server that refused it. Here a
  whole load has already waited 45 s.

## Examples

```ts
const pause = RETRY_PAUSES_MS[tries]; // undefined: no try is left
```

## Tests

Through `late-heights.test.ts` (the seconds at which the heights are asked for)
and `worker/ring-prefetch.test.ts`.
