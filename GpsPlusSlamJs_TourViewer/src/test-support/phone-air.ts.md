# phone-air.ts

## Purpose

Phone links that reach each other in one process, for the tests of the two phones check.

## Public API

- `phoneAir() -> { createLink, all }` - `createLink` stands in for `createPhoneLink`; `all(state)` puts every link into a state.

## Invariants & assumptions

- The codes are the words `OFFER` and `ANSWER`; every other text is refused.

## Tests

- Used by `phone-pair.test.ts` and `two-phones-check.test.ts`.
