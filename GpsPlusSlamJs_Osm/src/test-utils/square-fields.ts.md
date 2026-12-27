# `test-utils/square-fields.ts`

## Purpose

An invented map for tests of `allocate/`: square fields of 120 m, regions of 2,
4 and 8 fields width, square small cells. Quick to compute, and proof that the
allocation needs no H3.

## Public API

- `squareFields(cellM = 12): AllocationGrid`: a map without end around one
  point.
- `fieldAt(column, row)`, `fieldsUpTo(wide)`: ids of fields.
- `FIELD_M`: the side of a field.
- `evenGround(rating)`: the same rating everywhere.
- `patchyGround(seed, forbidden)`: a share of the fields is forbidden, the rest
  is mixed ground.

## Invariants & assumptions

- The small cells lie exactly in their field, and `120 / cellM` has to be a
  whole number.
- Test-only: not part of the package build.

## Tests

Used by the tests in `allocate/`.
