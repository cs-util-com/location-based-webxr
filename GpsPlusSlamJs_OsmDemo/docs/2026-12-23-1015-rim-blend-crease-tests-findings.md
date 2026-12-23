# Tests for the crease in the rim blend: findings

**Status:** one fault found and fixed, every remaining mutant explained.

## What was wrong

- `src/worker/rim-blend.ts` faded each post by its nearest side alone. On the
  diagonal of each corner the nearer side changes, and the slope jumped there
  by up to 1.5 times the step over the band: 7.2 % for a step of 14.3 m over
  300 m. The contract promises no crease.
- The fade now takes both sides: a post keeps the product of what each side
  alone would leave it. Beside a single side nothing changes.
- **What moves:** only posts within the band of two sides, the four corner
  squares of 300 m. There a post moves by up to a quarter of the step more
  than before (3.6 m for 14.3 m), most where both fades are one half. The rim
  and the ground a band inside stay the same.
- **The steepest added slope is unchanged only for equal steps** on the two
  sides of the corner: 1.5 times the step over the band. Where they step by the
  same amount in opposite directions it grew from 4.1 to 4.9 times the step over
  the band, half a band or more from the corner: 23 % instead of 20 % for 14.3 m
  over 300 m. The rise depends on that distance: from 6.7 to 7.3 at 0.3 bands,
  from 3.0 to 3.7 at 0.7. With a step on one side alone the slope fell, from 2.6
  to 2.5 at half a band. There is no crease in any of these cases.

## What the tests catch

- The earlier tests stayed green with a straight fade, with equal weights, with
  weights by the plain distance and with the fade by the nearest side. Each of
  these now turns at least one test red.
- **The parameters the bounds rest on:** posts 12 to 48 m apart, a band of 7 to
  15 posts, steps of up to 48 m of either sign; on the drawn ring (48 m posts)
  bands of 200, 300 and 500 m. At 200 m, about 4 posts, the bend bound passes
  with the crease in place: too few posts show it. At 300 and 500 m it fails.
- **Left out:** grids so small that opposite bands meet. The drawn ground is
  11 km wide.

## The mutation pass

- Stryker 10.2.0 with its vitest runner over `rim-blend.ts` and its two test
  files, on a separate copy of the tree; Stryker is not a dependency here.
- 161 mutants: 149 killed, 2 timed out, 10 survived (93.8 %).
- With the new crease tests but before the two reader tests, 12 survived. Two
  were gaps: the places the heights are asked for, and a non-finite height.
- The ten left cannot change a result; the reasons are in
  [the sidecar](../src/worker/rim-blend.ts.md#tests).
- The score is a reading, not a threshold.
