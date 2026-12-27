# `beads.ts`

**Purpose:** marks along the path of a ball.

## Public API

- `Beads(scene, color, size, max = 260)`: `add(p)`, `swell(i, p, size)`,
  `clear()`, `remove()` (also frees its memory).

## Invariants & assumptions

- With more than `max` beads the oldest one moves.

## Example

```ts
const trail = new Beads(view.scene, 0xffffff, 0.03);
trail.add(ball.p);
```

## Tests

None: drawing code.
