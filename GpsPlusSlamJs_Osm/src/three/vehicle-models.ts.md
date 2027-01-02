# `vehicle-models.ts`

## Purpose

The low-poly models of all kinds of vehicles, as one table a vertex shader can read.

## Public API

- `vehicleTable(isFar) -> { values, corners, triangles }`: a row for each kind, filled up with corners that make no triangle. `CORNER_FIELDS` numbers a corner: right, up, back, paint.
- `PAINT`: what the paint numbers below zero mean (body, second paint, lamps, legs of a cyclist); others are an sRGB colour.

## Invariants & assumptions

- The nose looks to -z, the wheels stand at 0, sizes are those of `VEHICLE_SIZE_M`.
- Near: about 370 triangles a car, 504 a bus. Far (`isFar`): 66 to 138.
- Normals come from the triangles in the fragment shader: none are stored.

## Tests

`vehicle-models.test.ts`: sizes, wheels at 0, triangles, lamps at the right end, finite numbers.
