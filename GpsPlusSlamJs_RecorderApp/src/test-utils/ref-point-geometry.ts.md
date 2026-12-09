# ref-point-geometry.ts

## Purpose

One-line: test geometry shared by the reference point display tests - an
alignment that puts an odometry point at a chosen world point, and the
ground distance between two places.

Test code only; one copy so the unit and the property test cannot drift
apart.

## Public API

- `alignmentPlacing(yaw, nue, target): Matrix4` - column-major 4x4, NUE in
  and out: a turn by `yaw` (radians) about up, then the shift that puts the
  odometry point `nue` at the world point `target`.
- `metresBetween(a, b): number` - ground distance in metres between two
  `{ lat, lon }` places, equirectangular at the latitude of `b`.

## Invariants & assumptions

- `metresBetween` is for places tens of metres apart (millimetre error
  there); it is no geodesic.

## Tests

Used by `../state/ref-point-display.test.ts` and
`../state/ref-point-display.property.test.ts`.
