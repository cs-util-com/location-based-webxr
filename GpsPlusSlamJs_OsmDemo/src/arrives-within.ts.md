# `arrives-within.ts`

## Purpose

A wait with an end. A request that hangs never rejects, so whoever awaits it
waits for ever; the page must not do that for the globe's code.

## Public API

- `arrivesWithin(arriving, limitMs): Promise<T>`: what `arriving` settles to,
  or a rejection once `limitMs` milliseconds have passed.

## Invariants & assumptions

- The wait is the framework's `utils/within`: a page that blocks its thread
  does not use up the limit.
- A rejection of `arriving` with an `Error` passes through as it is.
- No timer is left behind once either side has settled.
- The request is not cancelled (a dynamic import cannot be); a late answer, or
  a late failure, is dropped.

## Examples

```ts
const { createWorldGlobe } = await arrivesWithin(
  import("./world-globe.js"),
  30_000,
);
```

## Tests

`arrives-within.test.ts`: an arrival and a failure in time, each with no timer
left, and the rejection at the limit and not before.

No test data required.
