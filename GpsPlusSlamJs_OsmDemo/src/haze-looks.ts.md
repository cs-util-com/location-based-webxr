# `haze-looks.ts`

## Purpose

Four looks for the haze around the drawn city, for `cityhaze=a` to `d`. Each is one
GLSL function in the haze's own shader (`HazeGroundLayerLook` of the framework's
`haze-ground-layer`), drawn on the land and under the air.

- `a`, clean air: a light, slightly blue white close over the land; hills over the
  city stand out. One closed form, no map of the land.
- `b`, by place: thinner over a town, more over woods and water (told by the
  surface's own brightness and the land mask), deep in valleys, nearly none on
  ridges.
- `c`, ground fog: banks on the valleys' floor, a sum of 8 steps along the way. Their
  top follows a noise of three octaves that are turned against each other.
- `d`, watercolour: no haze; the land's own colours pale with the way from the
  city.

## Public API

- `HAZE_LOOKS`: per letter its `glsl` and its `air` at strength 1. `heightM` is the
  height where `a` and `b` have thinned to a little over a third, for `c` the
  height of a bank; for `d` the density is a share and the height unused.
- `hazeLight(level, sun, sunUp, into) -> into`: the light on the haze, scene-linear:
  what a white level surface shines back and, with the sun low, a part of its
  light on a surface that faces it, in a warmer tone.
- `hazeLookDepth(view, air) -> number`: the optical depth of the low haze, the twin
  of the GLSL `hazeDepth`. Nothing is validated: the caller is this app.

## Invariants and assumptions

- **The haze has the ground's light, not the air's.** From high up at a low sun the
  air on the way is still lit while the land is nearly dark; haze in that air's
  colour glowed at the city's edge.
- **It lies on the land.** Seen from above, its foot is the height of the point seen,
  not one flat level.
- Off the land's map (`haze-land.ts`), or before it is there, a place counts as a
  slope: little haze, no fog.
- Every division has a floor, so the level view at the horizon is a number.
- The densities, heights and tints were set by eye on a plain, on low hills and in
  the Alps, and not swept.

## Tests

`haze-looks.test.ts`: the light against the ground's from 60 degrees of sun to below
the horizon; the depth finite for every view and without a step at the horizon; a
mountain clear, a plain covered; four programs. The GLSL compiles only in a browser.
