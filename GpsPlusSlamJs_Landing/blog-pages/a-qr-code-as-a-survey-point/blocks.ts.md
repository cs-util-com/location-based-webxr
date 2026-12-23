# `blocks.ts`

**Purpose:** the orange blocks, and where the phone may put them.

## Public API

- `guesses(now, time, still)`: the possible placements as shift and turn. `still`
  keeps them from swaying.
- `clearness(i, doubt)`: how opaque guess `i` is drawn, 0 to 1.
- `block(ctx, cam, now, stop, guess, alpha)`: draws one block with its number.

## Invariants & assumptions

- Without doubt every guess is the true placement and only the first is drawn.
  Where the wall was moved, all of them moved with it.

## Example

`guesses({ ...now, doubt: 0 }, time, false)` are all the shift of the wall.

## Tests

`motion.property.test.ts`; `block` is drawing code.
