# `dark-room.ts`

**Purpose:** the room as it looks before it is scanned.

## Public API

- `darkRoom(): Scene`: always the same scene, shared by all views.

## Invariants & assumptions

- It shows the solids of `room.ts` themselves, so cubes lie exactly on them.

## Example

```ts
new RoomView({ capacity: 3200, behind: darkRoom() });
```

## Tests

None: drawing code.
