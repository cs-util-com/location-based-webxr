# gesture-variant.ts

## Purpose

Reads the address of `ar-gestures.html`: the variant to try, the thresholds, the desk view.

## Public API

- `parseVariant(search)` -> `{ params, desk, ignored }`. Never throws.

## The address

- The gestures' own keys, which the creator's page reads too: `../../ar-edit/ar-gesture-address.ts.md`.
- `view=desk`: the scene without AR.

## Invariants & assumptions

- The defaults are `DEFAULT_GESTURE_PARAMS`.
- A value it does not know, or a number that is not over 0 and within reason, takes the default and is listed in `ignored`. The page shows that list.

## Tests

`gesture-variant.test.ts`.
