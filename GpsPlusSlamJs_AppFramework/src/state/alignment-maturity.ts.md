# alignment-maturity.ts (state)

## Purpose

Re-exports [`utils/alignment-maturity.ts`](../utils/alignment-maturity.ts.md), so the published deep path `gps-plus-slam-app-framework/state/alignment-maturity` keeps working.

## Public API

Re-exports everything `utils/alignment-maturity.ts` exports, unchanged.

## Invariants & assumptions

- A pure re-export: no code of its own, nothing in the framework imports it.

## Tests

None of its own; the module's tests sit next to it in `utils/`.
