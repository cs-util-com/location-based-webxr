# `natural-ground-view.ts`

## Purpose

The 3D view's natural ground (`osm-h3`'s `createNaturalGround`): made when it is
first drawn, then kept in line with the scene's origin and the heights.

## Public API

- `naturalGroundOf(sun) -> NaturalGroundView`
  - `drawn()` - the ground to draw with; the first call makes it.
  - `setOrigin(origin)` - at the start and after each re-anchor.
  - `setGround(field, mesh)` - the heights and the mesh written from them.
  - `dispose()`.
- `writeHollows(field, mesh)` - the vertex attribute `groundHollow`, or none
  without heights.

## Invariants & assumptions

- A page that never draws natural ground makes neither noise nor hollows.
- The mesh has its rows from the north, the field from the south.

## Tests

`natural-ground-view.test.ts`.
