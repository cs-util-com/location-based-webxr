# position-precision.ts (state)

## Purpose

Re-exports [`utils/position-precision.ts`](../utils/position-precision.ts.md), so the published deep path `gps-plus-slam-app-framework/state/position-precision` keeps working.

## Public API

Re-exports everything `utils/position-precision.ts` exports, unchanged.

## Invariants & assumptions

- A pure re-export: no code of its own, nothing in the framework imports it.

## Tests

None of its own; the module's tests sit next to it in `utils/`.
