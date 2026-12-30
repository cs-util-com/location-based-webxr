# `test-utils/flat-triangles.ts`

## Purpose

What the specs of a flat mesh ask of it. Tests only.

## Public API

Positions are east, up and minus north per corner, three indices a triangle.

- `triplesOf(indices)`, `placeOf(positions, corner)`.
- `areaOf(positions, triangle)`, `totalAreaOf(positions, indices)` - with a sign: under 0
  for one that faces down.
- `cornersOnEdges(positions, indices)` - every corner that lies inside an edge of a
  triangle, as `corner:from-to`; empty where all meet corner to corner.

No error modes.

## Invariants & assumptions

- A corner within 1 mm of an edge lies on it, as in `mesh/water-seams.ts`.
- It asks every corner for every edge: for meshes of some hundred triangles.

## Tests

Used by the specs of `mesh/water-refine.ts` and `mesh/water-seams.ts`.
