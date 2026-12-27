# puppet-slice.ts

## Purpose

The page's state, and the words and the one button that follow from it.

## Public API

- `pageReducer`, `pageStart(settings)`, `pageActions`.
- `startButton`, `startWords` before the room; `roomButton`, `roomWords` in it. `TEXT` holds all words.

## Invariants & assumptions

- `aheadSet` drops what the control does not offer.
- A replay begins only when there is something to show, and ends when the phone finds its place anew.
- What changes in every frame (the figure, its path) is not in here.

## Tests

`puppet-slice.test.ts`.
