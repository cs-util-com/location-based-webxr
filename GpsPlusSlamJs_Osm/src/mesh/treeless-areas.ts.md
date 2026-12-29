# `treeless-areas.ts`

## Purpose

Finds the parks and cemeteries whose trees nobody mapped, so that the forest tiles can
scatter a few over them (`ForestTileOptions.parkTrees`, `cemeteryTrees`).

## Public API

Internal to the library; reached through `ForestFeatureIndex.treeless()`.

- `treelessAreas(features) -> Map<key, "park" | "cemetery">`. No error modes.

## Invariants & assumptions

- An area counts from 3000 m2, with less than one mapped tree in 5000 m2 and with no
  wood, orchard or tree row that begins in it. Parks and gardens are `park`.
- **Asked of the whole area,** so each forest tile over a park gets the same answer.
- Only what is loaded is counted: a park on the edge of the loaded map can lose its
  invented trees when the next map cell brings mapped ones.
- What is planted, in `forest-tiles.ts`: in a park one place in 260 m2, in a cemetery
  one in 520 m2, of which half are left out more than 14 m from the outline. Never on
  a path, a building, water, a sports ground, a playground or a square. An island in the
  water is a hole of it and gets trees; what lies underground keeps none away.
- Areas that overlap plant one tree per place, the first area by key that
  keeps the place.
- An area without geometry (a relation can come without it) is passed over.

## Tests

`treeless-areas.test.ts`: which areas count, density, clear ground, islands, what lies
underground, areas that overlap, the edge, off by default, conifers, the same from every
tile, the loop of a running track.
