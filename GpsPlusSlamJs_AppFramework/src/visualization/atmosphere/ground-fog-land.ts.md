# `ground-fog-land.ts`

## Purpose

The land under the ground fog as a map of 192 by 192 cells, 40 km wide: the
height, the floor of the valley there and the mean of the country around. Read
from the heights the land is drawn with.

## Public API

- `createFogLand(write) -> FogLand`: `write(land, centre)` gets three numbers per
  cell, the smallest z first, whenever the map is to be drawn anew. The array is
  reused: copy it to keep it.
  - `follow(centre, height, atMs)`: once a frame. Reads 8 rows and works the map
    out after the last. `height` gives undefined where no land is loaded.
  - `changed()`: read again. `forget()`: the frame's zero is at another place.
  - `share(atMs)`: 0 until heights are known, then up to 1 within 1.5 s.
- `valleyFloor(heights, n, reach)`: the lowest land within `reach` cells, smoothed.
- `FOG_LAND_HALF_M`: 20 000, half the map's width.

## Invariants and assumptions

- **Without a single height there is no map,** and `share` stays 0. A gap takes the
  value before it in its row.
- **Later heights come in over 1.5 s,** written 8 times a second.
- **The centre lies on whole cells** and moves only when the given one is more than
  2 km away. The map is then shifted by whole cells, so every place keeps its
  height.
- A cell is about 210 m wide, so a valley much narrower than that has no floor of
  its own.

## Tests

`ground-fog-land.test.ts`: the floor under a slope; nothing until heights are
known; no step in the share or in the heights; a moved centre; gaps; `forget`;
the rows a frame, and no reading while nothing changes.
