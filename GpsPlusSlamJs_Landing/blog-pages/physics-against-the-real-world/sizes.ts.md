# `sizes.ts`

**Purpose:** the room in the five cube sizes of the slider.

## Public API

- `SIZES`: metres, from coarse to fine.
- `lampRoom(level): { grid, total, hasPole }`.
- `centred(v, cell)`: the grid offset that puts the middle of a cube on `v`.

## Invariants & assumptions

- The pole of the lamp vanishes at the first two sizes. The sentences of the
  scene say so, and `sizes.test.ts` holds them together.

## Example

```ts
lampRoom(1).hasPole; // false
```

## Tests

`sizes.test.ts`.
