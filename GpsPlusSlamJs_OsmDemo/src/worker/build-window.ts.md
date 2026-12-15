# `worker/build-window.ts`

## Purpose

The ground one build covers: a box around the user, and how far the user may
walk before it moves.

## Public API

- `POSITION_BUCKET_DEG` (0.001): the step of the box's centre, 111 m of
  latitude.
- `buildCentre(position)`: the centre of the bucket the position lies in.
- `clipBoxAround(centre, halfWidthM)`: a box of that half width plus 5 %.

## Invariants & assumptions

- **The centre moves in steps.** With the bare position every step would build
  the whole city again. The user is at most 79 m from the centre, and the extra
  5 % are 120 m at the demo's extent, so the box always covers the drawn ground.
- The longitude reach is taken at the edge farthest from the equator, where a
  degree is shortest, so the box is never too narrow.

## Examples

```ts
const clip = clipBoxAround(buildCentre(position), TERRAIN_EXTENT_M);
```

## Tests

`build-window.test.ts`: the centre stays put for a step and moves with a walk.
`city-builder.test.ts` ("the build window") tests what is built from it.
