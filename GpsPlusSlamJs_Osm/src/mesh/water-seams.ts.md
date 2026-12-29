# `mesh/water-seams.ts`

## Purpose

Splits triangles where a corner of another one lies on the middle of their edge,
so that all of the water's triangles meet corner to corner.

## Public API

Inside `mesh/` only.

- `closeSeams(positions, indices)` - the new triangles, over the same corners.
  `positions` are east, up and minus north per corner.

No error modes.

## Invariants & assumptions

- The surface is cut square by square and band by band, and a corner of one band is
  often not one of the next. Rasterised, single pixels stay open there. And
  `water-refine.ts` cuts an edge by what is known at its two ends: beside a split
  edge it would cut one side only.
- Corners within 1 mm of an edge lie on it. The height is that of the edge, as both
  lie on the same triangle of the ground.
- Corners must be shared (`water-surface.ts` joins those within a millimetre): only
  an edge with a single triangle is looked at.
- **What stays open:** in map data of Cologne and Hamburg 536 and 244 edges of 28,000
  and 108,000, of 5,212 and 25,038 before.

## Example

```ts
const whole = closeSeams(positions, indices);
```

## Tests

- `water-seams.test.ts` - corners on two sides of one triangle, the same area, facing
  the same way; nothing changed where all meet.
- `water-seams.property.test.ts` - bands cut at places of their own: the same area, no
  corner inside another's edge, and a second pass changes nothing.
