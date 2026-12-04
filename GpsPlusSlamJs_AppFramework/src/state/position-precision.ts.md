# position-precision.ts (state)

## Purpose

Keeps the published deep path `gps-plus-slam-app-framework/state/position-precision` working. The module itself lives in [`utils/position-precision.ts`](../utils/position-precision.ts.md): it is pure, with no store or slice, so it moved to the other pure helpers.

## Public API

Re-exports everything `utils/position-precision.ts` exports, unchanged.

## Invariants & assumptions

- A pure re-export: no code of its own, nothing in the framework imports it.

## Tests

None of its own; the module's tests sit next to it in `utils/`.
