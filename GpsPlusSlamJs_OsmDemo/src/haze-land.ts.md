# `haze-land.ts`

## Purpose

The land around the city as a map for the haze's looks (`haze-looks.ts`): how high it
is, how high the floor of its valley is, and how high the country around stands. Made
from the heights the far land is drawn with, so it needs no download.

## Public API

- `createHazeLand() -> HazeLand`:
  - `uniforms`: `hazeLand` (red the height, green the valley's floor, blue the mean
    of the country around, metres over the city's y = 0) and `hazeLandSquare`
    (centre x and z, half width, and 1 once heights are there).
  - `follow(centre, height)`: once a frame; reads 8 of 192 rows while there is
    something to read. `height(x, z)` gives undefined where none is loaded.
  - `changed()`: other heights are there; the map is read again.
  - `dispose()`: frees the map.
- `valleyFloor(heights, n, reach)`: the lowest land within `reach` cells, smoothed.

## Invariants and assumptions

- 40 km wide, a cell about 210 m: a narrower valley is not seen.
- A missing height takes the one before it in its row, else the mean of the known.
- A view at rest reads nothing. A change during a reading starts one more after it.
- Heights are half floats: steps of 1 m from 1024 m over or under the city.

## Tests

`haze-land.test.ts`: the floor under a hill and on a plain; off without heights; the
filling; read once until it changes.
