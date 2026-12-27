# `solid-room.ts`

**Purpose:** the whole room as cubes of any size, without a phone.

## Public API

- `solidRoom(cell, share, offsetX?, offsetZ?): { grid, total }`. It never throws.

## Invariants & assumptions

- A cube is kept when surface covers more than `share` of one of its faces. That
  is why thin things vanish when cubes are large.

## Example

```ts
const { grid, total } = solidRoom(0.16, 0.17);
```

## Tests

`physics.test.ts` and `sizes.test.ts`.
