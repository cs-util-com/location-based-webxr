# store-subscribers.ts (state)

## Purpose

Re-exports [`composition/store-subscribers.ts`](../composition/store-subscribers.ts.md), so the published deep path `gps-plus-slam-app-framework/state/store-subscribers` keeps working.

## Public API

Re-exports everything `composition/store-subscribers.ts` exports, unchanged.

## Invariants & assumptions

- A pure re-export: no code of its own. The module lives in `composition/` because it imports `visualization/`, and `state/` holds the store without the views.

## Tests

None of its own; the module's tests sit next to it in `composition/`.
