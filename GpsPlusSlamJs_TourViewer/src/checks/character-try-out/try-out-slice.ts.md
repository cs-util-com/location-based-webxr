# try-out-slice.ts

## Purpose

The page's state (Redux): who can be tried out, who is chosen and who is shown, the variant, talking, the sensor, what was tried, what is wrong.

## Public API

- `createTryOutStore()`, `tryOutActions`, `TryOutState`, `VARIANTS`, `BUILT_IN`, `KING_ID`.
- Selectors: `candidatesOf`, `isPhoneHead`, `hintOf`; `partnerOf(id)`.
- `NOT_HERE`, `UNREADABLE`, `NO_NECK` - what the note says.

## Invariants & assumptions

- A character that is ready or fails after another one was chosen changes nothing.
- One that fails is replaced by the King.
- Where the head is lasts a frame and is not in the store.

## Tests

`try-out-slice.test.ts`.
