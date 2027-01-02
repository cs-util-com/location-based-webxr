# `test-utils/tufts.ts`

## Purpose

Reads the packed tufts of `mesh/meadow-tufts.ts` back as plain objects, for the tests.

## Public API

- `tuftsOf(built) -> { x, y, h, kind, bloom, size, seed, value }[]`: metres east, north and
  up in the scene's frame; the rest as it is packed.

Not exported from the library. No error modes; test use only.
