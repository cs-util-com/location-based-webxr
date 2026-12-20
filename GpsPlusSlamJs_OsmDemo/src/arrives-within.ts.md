# `arrives-within.ts`

## Purpose

A wait with an end. A request that hangs never rejects, so whoever awaits it
waits for ever; the city's start must not do that for an optional file.

## Public API

- `arrivesWithin(arriving, limitMs): Promise<T>`: what `arriving` settles to,
  or a rejection once `limitMs` milliseconds have passed.

## Invariants & assumptions

- A rejection of `arriving` passes through as it is.
- No timer is left behind once either side has settled.
- The request is not cancelled (a dynamic import cannot be); a late answer, or
  a late failure, is dropped.

## Examples

```ts
const { createWorldTrial } = await arrivesWithin(
  import("./world-trial.js"),
  5000,
);
```

## Tests

`arrives-within.test.ts`: an arrival and a failure in time, each with no timer
left, and the rejection at the limit and not before.

No test data required.
