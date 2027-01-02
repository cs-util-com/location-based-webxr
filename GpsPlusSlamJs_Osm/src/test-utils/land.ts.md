# `land.ts`

## Purpose

200 by 200 m of land for the tests of the natural ground, given in metres.

## Public API

- `landWay(id, tags, points)`, `landBox(id, tags, [west, south, east, north])` -
  ways in metres around the origin.
- `paintLand(features, over?)` - their ground raster with its detail. Throws
  when nothing was painted.
- `landTexel(tint, x, y)` - the place of a texel in `classes` and `detail`.

## Invariants & assumptions

Field parcels are off, so a field is one class byte.

## Tests

Used by `mesh/bare-ground.test.ts`, `mesh/ground-detail*.test.ts`,
`three/natural-ground/natural-ground.test.ts`.
