# `worker/build-window.ts`

## Purpose

The ground one build covers: a box around the user, and how far the user may
walk before it moves.

## Public API

- `buildCentre(position)`: the centre of the bucket the position lies in.
  A bucket is 0.001 degrees, 111 m of latitude.
- `clipBoxAround(centre, halfWidthM)`: a box of that half width plus 5 %.
- `buildArea(position, groundReachM): { clip, holdsRing }`: the box of a build
  on ground measured that far, and whether the user's cell and its neighbours
  lie in it whole. They do once the ground has its outer part (5568 m).

## Invariants & assumptions

- **The centre moves in steps.** With the bare position every step would build
  the whole city again. The user is at most 79 m from the centre, and the extra
  5 % are 120 m on the near ground, so the box always covers the drawn ground.
  On the far ground they are 278 m, for a ground whose centre lies up to 34 m
  from the user.
- The longitude reach is taken at the edge farthest from the equator, where a
  degree is shortest, so the box is never too narrow.

## Examples

```ts
const { clip, holdsRing } = buildArea(position, groundReachM);
```

## Tests

`build-window.test.ts`: the centre stays put for a step and moves with a walk;
the box covers the drawn ground; the far ground's box holds the seven cells
whole at any place between 75 degrees south and north.
`city-builder.test.ts` ("the build window") tests what is built from it.
