# replay-session.ts (state)

## Purpose

Re-exports [`composition/replay-session.ts`](../composition/replay-session.ts.md), so the published deep path `gps-plus-slam-app-framework/state/replay-session` keeps working.

## Public API

Re-exports everything `composition/replay-session.ts` exports, unchanged.

## Invariants & assumptions

- A pure re-export: no code of its own. The module lives in `composition/` because it imports `visualization/`, and `state/` holds the store without the views.

## Tests

None of its own; the module's tests sit next to it in `composition/`.
