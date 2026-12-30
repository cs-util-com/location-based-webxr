# `mesh/water-refine.ts`

## Purpose

Makes the triangles of the water finer where something changes quickly: at banks,
in wakes, and nowhere longer than the wind patches allow.

## Public API

Inside `mesh/` only.

- `refineWater(corners, indices, { shoreAt, isWake })` - the new triangles.
  `corners.middle(a, b)` adds the corner between two others; its distance to the
  bank is set here.

No error modes.

## Invariants & assumptions

- **An edge is cut by what is known at its two ends**, so both triangles beside it do
  the same and no gap opens. They have to share the edge (`water-seams.ts`).
- The longest edge is 35 m in open water, 18 m within 6 m of a bank and 5.5 m in a
  wake.
- **An edge from bank to bank** (across a canal, over a corner) gets a corner in its
  middle, or all of it would seem to be bank.
- Four rounds: in open water edges of up to 280 m become short enough, in a wake those of
  up to 88 m. The map's heights lie 12 m apart, so there the longest is 34 m.

## Example

```ts
const finer = refineWater(corners, indices, {
  shoreAt: (x, y) => banks.distanceM(x, y),
  isWake: wakes.isNear,
});
```

## Tests

- `water-refine.test.ts` - what is left alone, the longest edge in open water, at a
  bank and in a wake, a canal's middle.
- `water-refine.property.test.ts` - the same area, all facing the same way, corner to
  corner, every new corner knows its bank.
- `water-surface.test.ts` - the same on mapped water.
