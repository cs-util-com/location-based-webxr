# `near-details.ts`

## Purpose

Packs the small things that are drawn near the camera only, so that a page draws
all of them in one call.

## Public API

- `NearDetailBuilder`: `at(p, reachM)` says where what follows stands and how far
  it is seen; `face(corners, rgb)` adds a convex face, counter-clockwise from its
  front; `box(base, along, [length, width, height], rgb)` a box without its
  underside; `build() -> NearDetailMesh`. All points are ENU metres with a height.
  - `face` before `at` throws. A face with a number that is not finite is left out:
    one of them would delete the whole draw.
- `NearDetailMesh`: `positions` (east, up, minus north), `paint` (sRGB and the
  reach in units of `REACH_UNIT_M`), `indices` sorted by block, and `blocks`,
  `NEAR_BLOCK_FIELDS` numbers each: a sphere, the reach, 1 where it lies on a
  road or path (`at(p, reachM, onRoad)`), the first index and the number of indices.
- `shade(rgb, factor)`: a colour made darker or lighter.

## Invariants & assumptions

- A block is 48 m of ground and one reach, on roads or off them. Its sphere holds all of its corners.
- Each vertex carries its reach, so things that fade at different distances share
  one draw. A reach over 1020 m is cut to that.
- No normals: the page shades flat.

## Tests

`near-details.test.ts`: blocks and spheres, colour, reach and side, broken
numbers, the box, `shade`.
