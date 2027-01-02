# `mesh/ground-hollows.ts`

## Purpose

How much each post of the ground lies in a hollow or on a ridge. A hollow sees less
of the sky than a ridge; a light without bounces leaves that out.

## Public API

- `groundHollows({ heights, side, extentM, fine? }) -> Int8Array`: one signed byte
  for each post, -127 (ridge) to 127 (hollow), 0 for flat ground and even slopes, in
  the order of the ground's mesh: row by row from the north, each from the west. For
  a normalized vertex attribute. `RangeError` when the heights do not fill the grid;
  an empty grid gives an empty array.

## Invariants and assumptions

- The height is compared with its mean over a square of 36 m to each side (ditches,
  banks) and one of 120 m (valleys), each difference over that reach.
- **The mean is over metres, not posts:** the ground's grid is fine around the
  middle and coarse outside, and a mean of posts would draw that border as a line.
  It is the integral of the heights with straight lines between the posts, so an
  even slope is exactly 0 on both spacings.
- Near the edge the square shrinks to what is known and the value fades to 0 at it.
- A height that is not a number gives 0 where it is part of the mean.
- Time grows with the number of posts only: 30 ms for 284,089 on a desktop.

## Tests

`ground-hollows.test.ts`: the sign, the order of the rows, even slopes over a
change of the spacing, the edge, any heights and a hole in them, a wrong size.
