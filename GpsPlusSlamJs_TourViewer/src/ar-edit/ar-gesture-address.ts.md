# ar-gesture-address.ts

## Purpose

What a page's address sets of the fingers' gestures. The creator's page and `ar-gestures.html` read it with the same code, so a link that compares two variants means the same on both.

## Public API

- `gestureAddress(search)` -> `{ params, choice, ignored }`. Never throws.
  - `params`: the `GestureParams` of `ar-gesture.ts`.
  - `choice(key, known, fallback)`: reads one more key of the address, for a page with a switch of its own.
  - `ignored`: what the address says and nobody knows, as written there. It grows with each `choice`.

## The address

- `pan=height|move|none`: what two fingers moving side by side do.
- `twist=half|soft|full`: how far an item turns with two fingers.
- `lockpinch` (percent of the span), `locktwist` (degrees), `lockpan` (pixels): how far two fingers must go before their meaning is fixed.
- `grace` (milliseconds): how long a second finger may follow the first.

## Invariants & assumptions

- The defaults are `DEFAULT_GESTURE_PARAMS`.
- A value it does not know, or a number that is not over 0 and within reason, takes the default and is listed in `ignored`. `ar-gestures.html` shows that list; the creator's page writes it to the console.

## Example

```ts
const { params } = gestureAddress("?lockpinch=10&twist=soft");
```

## Tests

`../checks/ar-gestures/gesture-variant.test.ts` reads every key through it.
