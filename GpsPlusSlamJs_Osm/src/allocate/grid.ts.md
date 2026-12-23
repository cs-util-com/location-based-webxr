# `allocate/grid.ts`

## Purpose

The map as the allocation sees it: fields, regions, small cells. The interface
keeps the grid's own package out of this folder. The H3 version is
`createH3AllocationGrid` in [`../spatial/`](../spatial/h3-allocation-grid.ts.md);
tests bring an invented one.

## Public API

- `AllocationGrid`: see the comments at each method. An implementation answers
  for every field of its map and does not fail.
- `FieldCells`, `SmallCell`: the small cells of one field.

## Invariants & assumptions

- Ids are compared as text. The lower one wins a tie, so ids have to be the
  same on every device.
- Regions of different sizes lie inside each other: two fields that share a
  small region share the medium and the large one too.
- `fieldsWithin` may name too many fields, never too few.
- A field has no dents, and its small cells are of one shape.

## Examples

```ts
const grid = createH3AllocationGrid();
grid.fieldsOf(grid.regionOf(field, "medium")).length; // 49
```

## Tests

The interface has no code. `../spatial/h3-allocation-grid.test.ts` checks the
H3 version against these rules.
