# puppet-pose.ts

## Purpose

From the phone to the hand, and from the figure's state to what `theater-figure.ts` draws.

## Public API

- `handOf(phone, aheadM) -> Hand` - in the middle of what the phone sees.
- `placedOf(state, size) -> PlacedFigure` - on the ground below it and lifted from there, so that the shadow stays on the ground. A duck lowers the head by up to 40 % and lets it look down, by the values of `led-figure.ts`.

## Invariants & assumptions

- Turns are to the left of -z, as in `figure-place.ts`.

## Tests

`puppet-pose.test.ts`.
