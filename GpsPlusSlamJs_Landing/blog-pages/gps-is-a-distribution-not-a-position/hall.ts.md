# `hall.ts`

**Purpose:** the glass hall and the office blocks behind it.

## Public API

- `paintHall(c, lens)`, `paintBlock(c, lens, rect, height, seed)`.
- `HALL_WALLS`, `DECK`: their outlines on the ground, for the shadows.

## Invariants & assumptions

- The walls match `HALL` in `park.ts`, which the walk and the reflected signal
  use.

## Example

```ts
paintHall(c, lens);
```

## Tests

None: drawing code, checked by eye.
