# `city-surroundings.ts`

## Purpose

The fog on the land around the drawn city, so that the line at which the houses
stop does not show. The fog itself is the framework's
(`gps-plus-slam-app-framework/visualization/atmosphere/ground-fog`), which other
apps use as well; this file reads the page's switch and tells it where the loaded
cells end.

## Public API

- `surroundingsAtBoot(search) -> 'm4' | 'm2' | undefined`: `cityhaze=`. `m4`, few
  great banks, is the default on every device, also for a value it does not know;
  `m2` has banks over half the land; undefined for `off`, and then the page builds
  nothing of it.
- `createCitySurroundings(key, { still? }) -> CitySurroundings`: all of `GroundFog`
  but `setEdge`, and
  - `setCity(city, frame)`: the parts as they are drawn; the edge is made again only
    when the parts or the frame changed. A part that is no map cell (the border
    squares) has no outline. Corners beyond longitude 180 are taken the shorter way
    round (`lng-delta.ts`). A failure is thrown, leaves the fog off and is tried
    again with the next call.
  - `clear()`: no city is drawn any more (a failed refresh, every layer off): the
    fog is off until the next `setCity`.
- `fogPerfSection(fog | undefined)`: the performance log's `fog` section: the look,
  `off` included, the share of it that the last frame drew, and when a frame first
  had all of it (`wholeAtMs()`, on the frames' clock): a measurement takes the
  frames after that. The query alone does not tell, for a link without the key has
  the fog.

## Who calls it

- `main.ts` makes it and gives it the city; `building-view.ts` calls `drift` and
  `follow` before each draw; `world-globe.ts` calls `matchLand` in each frame that
  draws the globe, and `landChanged` when a tile of the relief has
  loaded: the globe's own tiles bring no heights.
- **Without the globe there is no fog:** with `world=off`, over the camera picture,
  or when the globe failed, nothing calls `matchLand`.

## Tests

`city-surroundings.test.ts`: the key; off until a cell is there and around it then;
off after a clear and back with the city; a cell on the antimeridian; a failed
edge, tried again; a part that is no cell; another place waits for its land; the
log's section.
