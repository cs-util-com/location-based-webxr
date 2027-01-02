# `contact-light.ts`

## Purpose

The arithmetic of the contact shade: how much of the sky a place between houses sees, and
what its light loses by that. Once in TypeScript, for the tests, and once as text for the
shaders, both built from `CONTACT_LIGHT`.

## Public API

- `CONTACT_LIGHT` (frozen): the directions and distances looked in, the floor of the light,
  the share the sun's own light loses, the line at the foot of a wall.
- `contactReachesM()`: the distances along one direction, 1.2 m to about 23 m: a wide street.
- `skyShare(slopes)`: the share of the sky level ground sees, by the steepest slope (rise over
  distance) in each direction; the mean of `1 / (1 + slope^2)`, which is the squared cosine of
  the skyline's height. No slopes, or none upward: 1.
- `shareAtHeight(open, tallM, highM)`: that share at a height up a wall, 1 above the houses.
- `contactDark(share)`: what is left of the sky's light, never below `floor`.
- `footLine(highM)`: the dark line where a wall meets the ground.
- `CONTACT_LIGHT_GLSL`: the last three under the same names.

Nothing throws: the callers pass finite numbers from their own arithmetic.

## Invariants & assumptions

- Open ground gives exactly 1, so a place without houses keeps its colours.
- Every function only darkens and never reaches black.
- `floor` 0.36 was compared with 0.24 in pictures: at 0.24 the ground of a lane that lies in
  shadow is nearly black.

## Tests

`contact-light.property.test.ts`: bounds, order by height and by the height of the houses,
open ground, the reach, the numbers in the shader text.
