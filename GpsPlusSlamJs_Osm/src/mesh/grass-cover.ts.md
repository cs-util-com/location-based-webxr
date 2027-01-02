# `grass-cover.ts`

## Purpose

Where grass grows, a metre at a time, with the height of the ground: what a page needs
to plant blades round its camera (`three/grass-field.ts`).

## Public API

- `buildGrassCover(features, { frame, groundHeightM?, box }) -> GrassCover`: plain
  buffers, for the worker. RangeError for a box that is empty or not finite.
- `grassAt(cover, x, y)`: a value of `GRASS_KIND`, 0 for none and outside the cover.
- `grassHeightAt(cover, x, y)`: metres, 0 in a tile without grass.
- `GRASS_KIND`: `lawn` (grass, village green, recreation ground, cemetery), `park`
  (parks and gardens), `meadow` (meadow, grassland, orchard), `rough` (heath).
- `GRASS_TILE_M` (32): the side of a tile.

## Invariants & assumptions

- **Only where the map names it.** Unmapped ground can be a car park or a desert. None
  on vineyards, fields, woods, scrub, sports pitches (many are artificial, and their
  lines would be hidden), roof gardens, or an area whose `surface` is not `grass`.
- **The order is the ground paint's** (`paintOrder`), so the blades never contradict the
  colour under them.
- **Clear by 0.75 m** of roads, paths, walls, hedges and houses. A metre counts by its
  middle and half its diagonal is 0.71 m, so no part of a metre with grass reaches into
  one. Railway tracks keep 3.15 m, for their bed. Grass goes on under a bridge and over a
  tunnel.
- **The lattice is fixed to the Earth:** counted from the nearest twentieth of a degree,
  so blades seeded by `latticeX/Y` stay where they are when the scene begins elsewhere.
  Scenes that begin on two sides of such a line plant other blades.
- Tiles of one kind take no block of cells, or an open meadow would cost a byte a metre.
- Heights are sampled every 4 m. The drawn ground has a post every 12 m, so between two
  samples the two differ by a few centimetres where the slope changes.

## Cost

Within 700 m, five runs each on a cloud machine in Node: New York 58 to 121 ms and
1.1 MB, London 64 to 137 ms and 1.9 MB, Prague 176 to 191 ms and 0.9 MB.

## Tests

`grass-cover.test.ts`: kinds, what stays bare, room for things, overlap, heights, size,
the lattice from another origin. `grass-cover.property.test.ts`: no grass on a path or
in a house in any layout, the same answer twice.
