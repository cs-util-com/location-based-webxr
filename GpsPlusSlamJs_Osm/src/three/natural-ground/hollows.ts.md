# `hollows.ts`

## Purpose

Where water gathers: how far each post of the ground's grid lies under its
surroundings. Natural ground is lush there and dry on a crest.

## Public API

- `groundHollows({ side, lines, heights }) -> Int8Array` - -127 a crest, 0
  level, 127 a hollow, in the grid's order.

## Invariants & assumptions

- An even slope is 0, whatever its tilt.
- The surroundings are 48 m away on four sides, or up to 6 posts where the grid
  is finer. Where it is coarser the result is scaled to 48 m, so the fine
  middle of the ground and its coarse ring agree.
- 3 m under the surroundings is a full hollow. Posts at the grid's edge are 0.

## Tests

`hollows.test.ts`.
