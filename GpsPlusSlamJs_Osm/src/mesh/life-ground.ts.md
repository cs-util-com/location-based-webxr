# `life-ground.ts`

## Purpose

What covers the ground round the middle of a city, as a raster that answers what everything that moves has to ask: is this water, is there room, how high are the roofs.

## Public API

- `LIFE_COVER`: one bit for each of house, water, road, rail, path, bridge, paved and sea. Several may be set; the sea is water as well.
- `buildLifeGround(features, { frame, box, groundHeightM? }) -> LifeGround`:
  - `at(place)`: the bits, 0 outside the box. `has(place)`: whether it is inside.
  - `heightAt(place)`: metres of the ground itself, 0 where nobody knows.
  - `topWithin(place, radiusM)`: the tallest roof or bridge, metres over the ground.
  - `share(place, radiusM, cover)`: 0 to 1.
  - `isAll(place, radiusM, wanted, unwanted)`: false as soon as the circle leaves the box.

## Invariants & assumptions

- A texel is 2 m, more in a very large box. What is narrower is drawn about one and a half texels wide, so nothing falls between two of them.
- A bridge is taken to reach 14 m up: the map rarely says how high it is.
- Underground features are left out.
- Streets are filled as slanted rectangles, and each polygon over its own rows only. A dense cell takes about 0.1 s.

## Tests

`life-ground.test.ts`: every cover, thin lines, roofs, the sea, the edge of the box.
