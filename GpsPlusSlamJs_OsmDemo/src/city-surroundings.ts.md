# `city-surroundings.ts`

## Purpose

The land around the drawn city, a trial that a link switches on and that is off
without it: a low haze that begins where the loaded map cells end and hides the
line at which the houses stop. Not one draw call more: a term in the haze's
shader (`gps-plus-slam-app-framework/visualization/atmosphere/haze-ground-layer`)
that reads a map of the edge (`city-edge.ts`), on the ground's lit material and on
the globe's tiles.

## Public API

- `surroundingsAtBoot(search) -> { haze } | undefined`: `cityhaze=` as a strength
  up to 4 (the plain haze, in the air's own colour) or as one of the looks `a` to
  `d` and `m1` to `m4` (`haze-looks.ts`); undefined for anything else, and then the page builds
  nothing of this.
- `surroundingsShareAt(heightM) -> number`: 1 up to 3 km over the city, 0 from
  12 km on, where the satellite picture shows the real land.
- `CITY_HAZE`: the haze at strength 1: a density of 1/600 per metre at the
  ground, thinner by e every 80 m up, whole from 300 m beyond the edge.
- `createCitySurroundings(choice, { still? }) -> CitySurroundings`:
  - `near`, `globe`: the haze's layer for the demo's scene and for the globe's,
    given to the two hazes when they are made.
  - `setCity(city, frame)`: the parts as they are drawn; the map is made again
    only when the parts or the frame changed. A part that is no map cell (the
    border squares) brings its houses and no outline.
    Corners beyond longitude 180 are taken the shorter way round
    (`lng-delta.ts`). A failure is thrown, leaves the haze off and is tried again
    with the next call.
  - `clear()`: no city is drawn any more (a failed refresh, every layer off):
    the haze is off until the next `setCity`.
  - `follow({ heightM, light })`: once a frame, before the draw: the share by
    the camera's height, and for a look the light on the ground.
  - `drift(atMs)`: the time of a shown frame, for the fog; nothing with `still`.
  - `matchGlobe({ nearFromWorld, lift, exposureRatio, height, landDrawn })`: once a globe
    frame, after `follow`: the matrix from the globe's world into the demo's scene,
    what makes a look equally bright in both scenes, and the drawn land's heights
    for the looks that need them (`haze-land.ts`). `landDrawn` is the drawn share of
    the far relief: the haze comes in with it.
  - `paintGround(material)`: patches the ground's lit material for good, before
    the haze does. `onTile`: a tile set's `load-model` listener, after those that
    give the tiles their material.
  - `dispose()`: frees the map.

## Invariants and assumptions

- **The plain haze is not over water;** the looks take the water as they choose. The patch gives the haze's shader its land
  (`ATM_HAZE_LAND`): on the globe's tiles `globeLand` of their own material, on
  the demo's ground the painted map's water and the heights' (`GROUND_BASE`).
- **The drift asks for no frame.** It moves on with the frames the page draws
  anyway, and stands where the page stands.
- **It waits for the far relief.** Before that the globe is a smooth ball far below
  the hills, and haze over it stands as a flat grey wall. Without a globe there is
  nothing to wait for.
- **Without a loaded cell it is off,** so a page that loads is not in fog.

## Tests

`city-surroundings.test.ts`: the key; the share by height; off until a cell is
there and on by the strength; off after a clear and back with the city; a cell on the
antimeridian; a failed edge, tried again; one map for both scenes; a part that is no cell;
one light in both scenes; a mix's noise and hour in both; in with the far relief; the drift, and none with `still`; the land macro on the ground and on a tile, once per tile. The shaders compile
only in a browser: open the page with `cityhaze=1`.
