# `spatial/segment-distance.ts`

## Purpose

How far two straight pieces lie apart in a plane. Obstacles in navigation and
the distances between allocated places read it from here.

## Public API

- `segmentDistance(a, b, c, d): number`: shortest distance between `a→b` and
  `c→d`; 0 when they meet.
- `pointToSegment(p, a, b): number`: shortest distance from `p` to `a→b`.

Neither throws. The answer has the unit of the points.

## Invariants & assumptions

- The points have to share one plane with equal units on both axes. Degrees of
  longitude and latitude do not: scale them first.
- A piece without length counts as its single point.

## Examples

```ts
segmentDistance({ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 2, y: 3 }, { x: 9, y: 3 }); // 3
```

## Tests

`segment-distance.test.ts`: crossing, side by side, end to end and pieces
without length.
