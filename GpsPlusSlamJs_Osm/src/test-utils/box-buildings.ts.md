# `test-utils/box-buildings.ts`

## Purpose

Buildings made of axis-parallel boxes in metres, and the height at which the
city build draws the lowest edge of each. Shared by the example and the
property spec of [`mesh/floating-parts.ts`](../mesh/floating-parts.ts.md).
Test-only: production code does not import it.

## Public API

- `box(id, tags, [west, south, east, north])` - one closed way.
- `part(id, minHeight, height, box, tags?)` - the same as a `building:part`;
  `min_height` is left out at 0.
- `bases(features)` - the lowest drawn vertex of each volume in metres, rounded
  to a centimetre, by feature key.
- `PLOT`, `OUTLINE` - a 40 m square and an office outline of 200 m on it.
- `splitTowerObjects()` - the three.js objects of a tower on a chunk border.
- `DEG_PER_METRE_NORTH`, `DEG_PER_METRE_EAST` - degrees per metre on the
  equator, where the boxes stand, by the frame's own ruler.

## Invariants & assumptions

- The frame lies on the equator, where a degree is equally long both ways.
- Nothing is validated: a box with west over east is the caller's mistake.

## Examples

```ts
bases([OUTLINE, part(2, 150, 200, PLOT)]); // { "way/2": 0 }
```

## Tests

- `floating-parts.test.ts` and `floating-parts.property.test.ts` use all of it.
