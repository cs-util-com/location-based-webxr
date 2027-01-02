# `three/meadow-ground.ts`

## Purpose

Gives the green ground near the camera soft dry, fresh and deep patches and small facets,
so that the ground between few tufts of grass is no flat colour.

## Public API

- `patchMeadowGround(shader, offset)`: for `onBeforeCompile` of a lit ground material whose
  world xz is east and minus north. `offset` is added to east and north and kept by
  reference. Throws an Error that names the part when three.js no longer has it.
- `MEADOW_PATCHES_M`, `MEADOW_FACETS_M`: from where to where they fade, metres.

## Invariants & assumptions

- Green ground only, told by the paint's colour: paths, squares and water stay as they are.
- Gone at 170 m. Arithmetic only: no texture, no draw.
- The patches stay on the Earth when the scene gets another origin, through `offset`.

## Tests

`meadow-ground.test.ts`: its place in three's own shader, the offset, a missing part.
