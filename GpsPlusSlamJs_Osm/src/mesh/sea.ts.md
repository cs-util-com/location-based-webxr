# `mesh/sea.ts`

## Purpose

Says where the open sea is. OpenStreetMap maps rivers and basins as areas, the
sea only by its coast line: `natural=coastline` ways, each with the land on its
left and the sea on its right.

## Public API

- `coastOf(features, frame): CoastPiece[]` - the coast's straight pieces in ENU,
  each way once, also when two map cells hold it.
- `seaMask(coast, xs, ys): Uint8Array | undefined` - 1 at sea for every point of
  a grid, row by row; `xs` and `ys` ascend and need not be evenly spaced.
  Undefined without a coast.
- `crossRows(ys, a, b, cross)` - where an edge crosses each row of a grid.
- `firstFrom(values, limit)` - the first index of ascending values not below a
  limit.

No error modes: nothing throws, and a coast without length is skipped.

## Invariants & assumptions

- **From the coast line, not from the heights.** Compared at 16 coasts on a grid
  of 48 m (heights at zoom 12):
  - "Sea is what lies at 0 m or lower" calls 45 % of New Orleans and 8 % of
    Amsterdam sea, and misses 61 % of the sea at Marseille and 29 % at
    Copenhagen.
  - The stored sea lies at -2 m in Boston, -1 in New York, -0.5 in Miami and
    0.5 in Marseille, so no other limit works for all of them: at 1 m Amsterdam
    is 60 % sea.
- **No coast, no sea.** A polder, a lake shore or an airfield at 0 m stays land.
  Open sea in a map cell without a coast is known by its neighbour's.
- **The coast needs no end.** Its ways are cut off where the loaded map ends, so
  they close no area. The points beside each crossing with a grid line are
  marked, then the marks spread to their neighbours. Every step over the coast
  has a mark at both ends, so nothing leaks through it.
- **Where a piece is missing the nearest coast decides** (along the grid lines).
  That is a guess, and only for ground no loaded map cell covers.
- With no coast line inside the grid the side of the nearest piece decides for
  all of it.
- Two coasts between neighbouring points (a spit narrower than the spacing) are
  not seen.
- Cost: 55 to 80 ms for 2048 by 2048 points in Node on a server CPU (Rio de
  Janeiro 3,254 pieces, Helsinki 11,717). Without a coast nothing is made.

## Examples

```ts
const coast = coastOf(features, frame);
const sea = seaMask(coast, xs, ys);
const isSea = sea?.[row * xs.length + col] === 1;
```

## Tests

`sea.test.ts` - the side in each direction, an island and a basin, a coast that
ends inside the picture or is missing a piece, open sea far from any coast, no
coast, a way held twice, and a property against `containsPoint` for islands of
any shape. `ground-tint.test.ts` ("at the sea") - the paint.
