# `haze-looks.ts`

## Purpose

Looks for the haze around the drawn city, for `cityhaze=a` to `d` and `m1` to `m4`. Each is one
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
- `m1` to `m4`, mixes: dense banks with gaps on the valleys' floor and over water,
  and between them a thinner, bluer and darker haze. One shader with four sets of
  numbers: `m1` few low banks, `m2` banks over about half the land, `m3` a sea of
  fog in nearly clear air, `m4` few great banks in more haze. The banks are a sum
  of 3 steps with the noise from a texture (`haze-noise.ts`); a view that stays over
  the highest bank takes none.

## Public API

- `HAZE_LOOKS`: per letter its `glsl` and its `air` at strength 1. `heightM` is the
  height where `a` and `b` have thinned to a little over a third, for `c` the
  height of a bank; for `d` the density is a share and the height unused.
- `hazeLight(level, sun, sunUp, into) -> into`: the light on the haze, scene-linear:
  what a white level surface shines back and, with the sun low, a part of its
  light on a surface that faces it, in a warmer tone. From about 20 degrees of sun
  on it is a neutral grey of the ground's brightness.
- `hazeOver(surface, haze, keep) -> Vector3`: a surface behind a haze that lets
  `keep` of it through, the twin of the GLSL `hazeOver`, used by `c` and
  the mixes.
- `hazeMixOf(look) -> HazeMix | undefined`: a mix's haze (its density over the
  banks', its height) and its banks' cover and size.
- `hazeCoverAt(cover, { sunUp, sunEast }) -> number`: the cover at an hour: up to
  1.3 times in the morning, 0.6 times under a high summer sun, never none.
- `hazeLookDepth(view, air) -> number`: the optical depth of the low haze, the twin
  of the GLSL `hazeDepth`. Nothing is validated: the caller is this app.

## Invariants and assumptions

- **The haze has the ground's light, not the air's.** From high up at a low sun the
  air on the way is still lit while the land is nearly dark; haze in that air's
  colour glowed at the city's edge.
- **Fog is white by day.** The light on the ground has a tone of its own (a cream
  sun, a blue sky), and a bank that lets half a green meadow through is cream when
  the colours are only mixed. So the light on the haze loses its hue as the sun
  rises, and the haze takes the ground's hue before its brightness.
- **It lies on the land.** Seen from above, its foot is the height of the point seen,
  not one flat level.
- Off the land's map (`haze-land.ts`), or before it is there, a place counts as a
  slope: little haze, no fog.
- **The hour changes the banks, the weather of the day does not:** the cover
  follows the sun alone, and says nothing about today.
- **No edge of the map shows in a mix.** Banks gather over water because it is the
  lowest land on the smooth map of heights. Told by the surface seen, a bank had
  the outline of the river below it.
- **A step of the mixes has a closed form:** how much of it lies under the bank's
  top. Points moved per pixel instead left dotted rims on the banks.
- Every division has a floor, so the level view at the horizon is a number.
- The densities, heights and tints were set by eye on a plain, on low hills and in
  the Alps, and not swept.

## Tests

`haze-looks.test.ts`: the light against the ground's from 60 degrees of sun to below
the horizon, and white by day in a warm light; a meadow behind half a bank without its
yellow; the depth finite for every view and without a step at the horizon; a
mountain clear, a plain covered; the cover by
the hour, without a step; a mix's haze thinner than `a`. The GLSL compiles only in a browser.
