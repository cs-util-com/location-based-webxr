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
  (parks and gardens), `meadow` (meadow, grassland, orchard), `rough` (heath, and the
  grassland of a dry climate), `open` (unmapped country).
- `GRASS_TILE_M` (32): the side of a tile.

## Invariants & assumptions

- **One guess:** unmapped ground has `open` grass where the climate is green (dryness up
  to 0.35, not polar), no houses stand within the paint's own limit for homes, and it is
  not the sea. In a dry or polar land it stays bare. It keeps off the pavement that a
  street's `sidewalk` tags ask for: 3 m, or 7 m to one mapped as a way of its own.
- None on vineyards, fields, woods, scrub, sports pitches (many are artificial, and their
  lines would be hidden), roof gardens, or an area whose `surface` is not `grass`.
- **The order is the ground paint's** (`paintOrder`), so the blades never contradict the
  colour under them.
- **Clear by 0.75 m** of roads, paths, walls, hedges and houses. A metre counts by its
  middle and half its diagonal is 0.71 m, so no part of a metre with grass reaches into
  one. Up to 1.4 m beside an edge stay bare. Railway tracks keep 3.15 m, for their bed. Grass goes on under a bridge and over a
  tunnel.
- **The lattice is fixed to the Earth:** counted from the nearest twentieth of a degree,
  so blades seeded by `latticeX/Y` stay where they are when the scene begins elsewhere.
  Scenes that begin on two sides of such a line plant other blades.
- Tiles of one kind take no block of cells, or an open meadow would cost a byte a metre.
- Heights are sampled every 4 m. The drawn ground has a post every 12 m, so between two
  samples the two differ by a few centimetres where the slope changes.

## Cost

Within 700 m, five runs each on a cloud machine in Node: London 111 to 127 ms and
1.9 MB, New York 123 to 306 ms and 1.2 MB, Sydney 174 to 231 ms and 1.3 MB, Prague 242 to
341 ms and 1.0 MB, open hills 52 to 84 ms and 1.6 MB.

## Tests

`grass-cover.test.ts`: kinds, the guess for unmapped ground, dry
grassland, pavements, what stays bare, room for things, overlap, heights, size, the lattice from another origin. `grass-cover.property.test.ts`: no grass on a path or
in a house in any layout, the same answer twice.
