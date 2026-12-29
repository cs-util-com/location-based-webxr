# skeleton-guess.ts

## Purpose

A first skeleton from the outline and the proportions of a body.

## Public API

- `guessSkeleton(pixels, layout, neckSeen) -> Skeleton`: `layout` and `neckSeen` as the head finder says them. Always gives all points; what it made up has a low `sure`.

## Invariants & assumptions

- Hands are the far ends of what is as thick as an arm, the hips are a little above where the legs part, elbows and knees are half way.
- An arm is held still in a walk when it lies on the body for more than 65 % of its lower half, points up, or holds something that reaches further than 9 % of the body beyond the hand. The way to what it holds has to lead through the hand: a broad hip beside it is not held.
- What the hands hold comes from `held-guess.ts`; `held` is always there, also when it is empty.
- It is wrong where the outline does not tell: a plume for a head, wide sleeves, animals on four legs. `sure` is low there.
- It ran on the painted characters, a robot, arms far from the body, a spear across it and a robe. No collection of drawn characters was measured.

## Tests

`skeleton-guess.test.ts`.
