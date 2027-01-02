# `worker/build-window.ts`

## Purpose

The ground one build covers: a box around the user's map cell, which stays while
the user is in that cell.

## Public API

- `groundCentre(position)`: the middle of the map cell the position lies in. The
  ground is centred there too ([`terrain-loads.ts`](terrain-loads.ts.md)).
- `clipBoxAround(centre, halfWidthM)`: a box of that half width plus 5 %.
- `buildArea(position, groundReachM): { clip, holdsRing }`: the box of a build
  on ground measured that far, and whether the user's cell and its neighbours
  lie in it whole. They do once the ground has its outer part (5568 m).

## Invariants & assumptions

- **The centre follows the map cell, not the user.** The box is in the key of
  every drawn cell, so each move of it builds the whole city again. Inside a cell
  the seven drawn cells are the same wherever the user stands.
- **The box always covers the drawn ground.** The ground's centre lies up to 34 m
  beside the box's, and the extra 5 % are 120 m on the near ground, 278 m on the
  far one.
- **The user is up to 1.6 km from the centre** (each axis, anywhere between 75
  degrees south and north). The seven cells reach 4.1 km from it at most, which
  the far ground covers. Its fine part, 2.4 km each way, ends 0.8 km from a user
  at a cell's corner, and so does all the ground when the far heights fail.
- The longitude reach is taken at the edge farthest from the equator, where a
  degree is shortest, so the box is never too narrow.

## Examples

```ts
const { clip, holdsRing } = buildArea(position, groundReachM);
```

## Tests

`build-window.test.ts`: the centre is the same anywhere in a map cell and
another one outside it; a user at a cell's corner has over 750 m of near ground
ahead; the box covers the drawn ground; the far ground's box holds the seven cells
whole at any place between 75 degrees south and north.
`city-builder.test.ts` ("the build window") tests what is built from it.
