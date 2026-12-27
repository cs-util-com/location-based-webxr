# `words.ts`

**Purpose:** the sentences for readers who do not see the scene.

## Public API

- `HANDLE[scene]`: the label of the handle. Empty in the last scene, which has
  none.
- `outcome(scene, wishes)`: what there is to see after the reader did something.

## Invariants & assumptions

- Faint blocks are called possible places: they stand for what the phone cannot
  know yet, not for something the framework draws.

## Example

`outcome("lost", hang(wishes, true))` starts with "The code is on the wall."

## Tests

`gestures.test.ts`.
