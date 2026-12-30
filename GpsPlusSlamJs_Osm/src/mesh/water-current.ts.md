# `mesh/water-current.ts`

## Purpose

The current of a map's rivers, from their mapped middle lines.

## Public API

Inside `mesh/` only.

- `currentOf(lines)` - a function `(x, y) => [east, north]` in metres a second, for
  the lines of `water-kinds.ts`. `[0, 0]` where none that flows is within 250 m,
  plus one 30 m square: between its corners the current is a mix of theirs.

No error modes. A line of no length moves nothing.

## Invariants & assumptions

- **A mean, not the nearest line.** Taking the nearest one jumps in the middle
  between two rivers, and the waves on both sides would run apart. Each line is read
  every 15 m, a place counts by `((1 - d²/R²) / (d² + 20²))²`, and the mean is worked
  out every 30 m and straight between.
- So the current is slower where two rivers meet head on, and never faster than its
  rivers.
- Banks are not known here: the shader slows the water beside them.
- The way is mapped in the direction of the flow; one mapped the other way round
  flows the wrong way.

## Example

```ts
const current = currentOf(waterLines(features, frame));
const [east, north] = current(120, -40);
```

## Tests

- `water-current.test.ts` - the direction, lines cut differently, still water.
- `water-current.property.test.ts` - no jump and no more speed than the rivers have.
