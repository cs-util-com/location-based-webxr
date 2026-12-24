# `spatial/h3-allocation-grid.ts`

## Purpose

The map for `osm-h3/allocate`, cut into H3 cells: a field is a cell of level
10, the three sizes of a region are levels 9, 8 and 7, and a small cell is the
level 13 cell this package rates. It lives here because the allocation itself
imports no grid package.

## Public API

- `createH3AllocationGrid(): AllocationGrid`: the grid of the whole earth. It
  holds nothing, so one is enough and a second one costs nothing. h3-js throws
  for an id that is no cell.
- `FIELD_RES`: 10, for `latLngToCell`.

## Invariants & assumptions

- `cellsOf` names more small cells than lie in the field. The children of a
  field do not fill it: some lie outside, and some inside belong to the next
  field.
- All small cells of a field count as the shape of its middle one. Inside of
  one field they differ by less than a millimetre.
- `fieldsWithin` compares middles along the great circle, so it names a few
  fields too many. It is checked against real borders in the flat plane of the
  allocation, up to the 3,000 m that rules may ask for and across a pentagon.
- A region is the cell the field descends from. Its fields are therefore not
  exactly the ones inside the outline of the region's own cell.
- **Fields near 180 degrees stay undecided.** The grid itself reads across the
  line, but the box of a map tile cannot cross it, so small cells that need such
  a tile never get a settled rating (`score/affordance-index.ts.md`). That is a
  strip as wide as a map tile, some kilometres, in Fiji and the east of Russia.
- A field that is one of the twelve pentagons of its level has fewer
  neighbours. All of them lie in the sea.

## Examples

```ts
const grid = createH3AllocationGrid();
const field = latLngToCell(50.1, 8.6, FIELD_RES);
grid.fieldsOf(grid.regionOf(field, "small")).length; // 7
```

## Tests

- `h3-allocation-grid.test.ts`: regions inside each other, small cells against
  the area of the field, `fieldsWithin` against the distance between borders, at
  several latitudes and across 180 degrees, and grounds of a centimetre on the
  lines between small cells.
- `h3-allocation.corpus.test.ts`: the whole allocation on stored map data near
  the rim of a map tile, with the tiles in different orders.
