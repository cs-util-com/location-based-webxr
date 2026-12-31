# `measuring/point-end.ts`

## Purpose

Decides when a measured point is done. The app sets it by itself and asks for the next one.

## Public API

- `doesPointEnd(quality, rayCount, isOwnView?): boolean`: `quality` is `measurePoint(rays)`, `isOwnView` (default true) whether the last ray came from a place of its own (`isGoodPlace` of `aim.ts`). Never throws.
- `MAX_RAYS` (6): the last ray of a point.

## The rule

- **Two rays** never set a point. Even when they pass within 0.3 degrees, a ray aimed at a wrong spot went unnoticed in 18 to 23 % of simulated tries: a miss to the side only moves the meeting point nearer or farther.
- **A good point** sets itself with three rays when none misses it by more than 0.5 degrees, otherwise with four. A ray that is left out does not count.
- **A ray from the place of an earlier one** ends no point before the 5th: it only repeats that ray, also a wrong one. Who insists on such a shot keeps it, and needs one from another place as well.
- **A weak point** sets itself on the 5th ray and stays marked weak.
- **Rays that disagree or do not meet** never set a point. After the 6th only taking one back helps.

## Invariants and assumptions

- **What the rule still misses,** in simulated tries with a hand of 0.15 to 0.3 degrees that follows the guidance of `aim.ts`: a second ray aimed 2 degrees off ends a point with three rays in up to 4 % when the third shot goes further on, and in 2 to 9.5 % when it falls between the first two. A first ray that far off does so in up to 41 % after one big step, and even with a fourth ray most such points end wrong: at 5 m by about 17 cm, more than the error they state. Only a miss of clearly more than the 1 degree at which rays disagree is found reliably.

- 0.5 degrees rests on made-up rays with 0.15 to 0.6 degrees of aiming error; no hand has been measured. A hand of 0.6 degrees or worse would rarely pass with three rays, but would not be less safe.
- The decision is recorded with the ray that ended the point, so a changed rule never changes which rays belong to which point of an old recording.

## Example

```ts
const isEnd = doesPointEnd(measurePoint(rays), rays.length);
```

## Tests

`point-end.test.ts`: both sides of 0.5 degrees, a ray that is left out, weak points, and rays that never make a point.
