# `test-utils/little-town.ts`

## Purpose

An invented town for tests about houses and areas: rectangles in metres around a
point, cut into map tiles as a map server does it.

## API

- `new LittleTown(middle)`
  - `draw(tags, [west, south, east, north], id?)`: adds a rectangle.
  - `cellAt(x, y)`: the small cell there.
  - `tiles(features?)`: the 19 map tiles around the middle. Each has what
    reaches into its box, so an object can be in several.
  - `indexOf(tiles?)`: an `AffordanceIndex` that holds them.
- `TOWN_TABLE`: `landuse=grass` is worth 9 for `trade`, water forbids it, and a
  building says nothing.
- `AT_THE_RIM` lies on the line between two map tiles, `IN_A_TILE` far from it.

## Invariants & assumptions

- Test helper only: no part of the package.
- The tiles come sorted from the middle outwards.
