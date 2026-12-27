# finger-turn.ts

## Purpose

Keeps which fingers are on the figure and what they ask of it.

## Public API

- `createFingerTurn({ partAt, spanPx }) -> { send(event), held() }` - `send` takes the events of `ar-edit/ar-pointers.ts`; `held()` is where the head is wanted, `null` when no finger is down. Never throws.

## Invariants & assumptions

- The first finger decides between head and body until all are gone.
- When a finger lands or leaves, the angles stay and the way is counted anew, so nothing jumps.
- With two fingers only the tilt changes. A third one does nothing.

## Tests

`finger-turn.test.ts`.
