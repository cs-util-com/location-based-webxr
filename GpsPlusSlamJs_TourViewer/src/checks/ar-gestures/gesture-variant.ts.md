# gesture-variant.ts

## Purpose

Reads the address of `ar-gestures.html`: the variant to try, the thresholds, the desk view.

## Public API

- `parseVariant(search)` -> `{ params, desk, ignored }`. Never throws.

## The address

- `pan=height|move|none`: what two fingers moving side by side do.
- `twist=half|soft|full`: how far an item turns with two fingers.
- `lockpinch` (percent of the span), `locktwist` (degrees), `lockpan` (pixels): how far two fingers must go before their meaning is fixed.
- `grace` (milliseconds): how long a second finger may follow the first.
- `view=desk`: the scene without AR.

## Invariants & assumptions

- The defaults are `DEFAULT_GESTURE_PARAMS`.
- A value it does not know, or a number that is not over 0 and within reason, takes the default and is listed in `ignored`. The page shows that list.

## Tests

`gesture-variant.test.ts`.
