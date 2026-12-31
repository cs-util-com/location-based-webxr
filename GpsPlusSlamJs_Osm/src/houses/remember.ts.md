# `houses/remember.ts`

## Purpose

Keeps a cache from growing without end while somebody walks through a town.

## Public API

- `remember(held, key, value, most)`: stores a value in a `Map`. At `most`
  entries the oldest one goes first.

## Invariants & assumptions

- Oldest means stored first, not used last. What is dropped is worked out again
  and comes out the same, so only time is lost.
- `most` is at least 1.

## Tests

Through `house-map.test.ts` and `house-map.property.test.ts`: answers never hang
on what is remembered.
