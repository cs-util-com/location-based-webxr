# `road-brush.ts`

## Purpose

Paints strips and flat shapes on a road in the road's own metres: along it, across it.

## Public API

- `roadBrush(out, points, surface, liftM) -> RoadBrush`: for the road through `points`
  (ENU), on `surface` (`roadGroundIndex` of its ribbon), `liftM` over it.
  - `strip([from, to], [a, b], paint) -> boolean`: whether anything was painted.
  - `shape(corners, paint) -> boolean`: a convex shape, corners in either order; false
    when one lies beyond an end of the road.
  - `at([along, across])`: the place seen from above. `lengthM`: the road's length.
  - `paint`: `rgb`, `reachM` (how far it is seen), `overM` (over other paint).

## Invariants & assumptions

- **Round a bend** a strip has the corners the road's edge has, on the bisector. A piece
  that would fold over inside a tight bend is left out.
- **Cut only where the ground asks:** where the road stands 4 mm over or 3 cm under the
  straight face, looked at every 4 m; no face is longer than 48 m, because a face belongs
  to the block it starts in.
- Nothing is painted where the road has no surface.

## Tests

`road-brush.test.ts`: left and along, cuts, bends, shapes that face up, no surface.
`lane-lines.property.test.ts` runs it over random streets and ground.
