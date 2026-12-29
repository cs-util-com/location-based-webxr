# `city-surroundings.ts`

## Purpose

The land around the drawn city, two trials that a link switches on and that are
off without it: a low haze that begins where the loaded map cells end, and a
town's colours on the far land where the houses reach that edge. Both hide the
line at which the houses stop. Not one draw call more: a term in the haze's
shader (`gps-plus-slam-app-framework/visualization/atmosphere/haze-ground-layer`)
and a patch on the ground's lit material and the globe's tiles, both reading one
map of the edge (`city-edge.ts`).

## Public API

- `surroundingsAtBoot(search) -> { haze, town } | undefined`: `cityhaze=` as a
  strength up to 4 and `fartown=` up to 1; undefined when neither is above 0,
  and then the page builds nothing of this.
- `surroundingsShareAt(heightM) -> number`: 1 up to 3 km over the city, 0 from
  12 km on, where the satellite picture shows the real land.
- `CITY_HAZE`: the haze at strength 1: a density of 1/600 per metre at the
  ground, thinner by e every 80 m up, whole from 300 m beyond the edge.
- `createCitySurroundings(choice) -> CitySurroundings`:
  - `near`, `globe`: the haze's layer for the demo's scene and for the globe's,
    given to the two hazes when they are made.
  - `setCity(city, frame)`: the parts as they are drawn; the map is made again
    only when the parts or the frame changed. A part that is no map cell (the
    border squares) brings its houses and no outline.
    Corners beyond longitude 180 are taken the shorter way round
    (`lng-delta.ts`). A failure is thrown, leaves both off and is tried again
    with the next call.
  - `clear()`: no city is drawn any more (a failed refresh, every layer off):
    both are off until the next `setCity`.
  - `follow({ heightM, neutral })`: once a frame, before the draw: the share by
    the camera's height, and the town's colour, a greyer and warmer form of the
    ground's neutral, so it follows the scheme.
  - `matchGlobe({ gain, lift }, nearFromWorld)`: once a globe frame, after
    `follow`: the globe's light over the city's in the ground's two parts
    (`ground-base.ts`) and the matrix into the demo's scene. The globe's tiles
    divide the town's colour by the gain, the city's ground multiplies it by the
    lift, so at a low sun both sides show one town.
  - `paintGround(material)`: patches the ground's lit material for good, before
    the haze does. `onTile`: a tile set's `load-model` listener, after those that
    give the tiles their material.
  - `dispose()`: frees the map.

## Invariants and assumptions

- **Nothing over water.** The patch gives the haze's shader its land
  (`ATM_HAZE_LAND`): on the globe's tiles `globeLand` of their own material, on
  the demo's ground the painted map's water and the heights' (`GROUND_BASE`).
- **Without a loaded cell both are off,** so a page that loads is not in fog.
- **The town is invented** and says nothing about a place: blocks of 90 by 70 m
  turned by the district, a fifth of them green, in quarters of different
  lightness and between parks, frayed out by noise until about 11 km from the
  edge. A park is made of whole blocks, so its edge has corners. A block that is smaller than a few pixels becomes the mean
  colour, so it does not flicker.
- The height ramp's unlit material has the haze and no town: it is a look for
  measuring.

## Tests

`city-surroundings.test.ts`: the keys; the share by height; off until a cell is
there and on by the strength; off after a clear and back with the city; a cell on the
antimeridian; a failed edge, tried again; one map for both scenes; a part that is no cell;
the land macro and the patch on the ground and on a tile, once per tile; the
town's colour in the globe's light. The shaders compile only in a
browser: open the page with `cityhaze=1&fartown=1`.
