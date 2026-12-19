# `compare-tiles.ts`

## Purpose

Shows whether built tiles hold what the public servers answered for the same
cells, before a region is published.

## Public API

- `pnpm run region:compare --tiles <folder> --cells <cell,cell>` - one JSON
  line per cell: the data time of both tiles, the number of equal elements,
  and the ids of those only in one tile or different, with the parts that
  differ. It reads the tile host with `GET`, which asks no Overpass server. A
  cell that is not stored or not built is reported as such.
- `diffElements(built, stored)` - the comparison itself.

## Invariants & assumptions

- The two tiles have different data times, so differences are expected. Each
  must come from an edit made between the two times: look the id up in the
  OSM history. When only `geometry`, `bounds` or `members` differ, the edit
  can be on a node of the way or a member of the relation, whose own history
  then shows nothing. A difference without any such edit is a fault of the
  build.

## Tests

`compare-tiles.test.ts`.
