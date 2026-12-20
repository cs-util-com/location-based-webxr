# two-phones-store.ts

## Purpose

The state of `two-phones-check.html`: the results so far, the step on screen, how far the pairing is and what the page is doing.

## Public API

- `createTwoPhonesStore(storage)` - the Redux store, filled with what the browser kept.
- Actions: `stepShown`, `statusChanged`, `setupChanged`, `prepared`, `pairingChanged`, `roundBegun`, `roundReplaced`, `failureAdded`.
- `liveRound(state)` - the round whose link this page holds.

## Invariants & assumptions

- The person stops Chrome after the first step. The page then goes on with step 2, and with step 3 once a round exists.
- A link does not survive a reload, so `liveId` and `pairing` are not kept.
- Every change of the results is written to the storage at once; `saved` turns `false` when the browser refuses.

## Tests

- `phone-pair.test.ts`, `two-phones-check.test.ts`.
