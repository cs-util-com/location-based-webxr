# `region-tile.ts`

## Purpose

Builds one tile from a local Overpass server by running the Worker's own fill
against an empty in-memory bucket, so that the query, the checks, the size
limits, the key and the metadata are the Worker's and not a copy of them.

## Public API

- `buildRegionTile(cell, deps)` - the tile (`key`, `bytes`, `options`,
  `rawBytes`, and `empty` for a valid answer without elements), or `{ failed }` with the fill's own result name and the HTTP
  status when there was one. Throws only for a name that is no tile cell.

## Invariants & assumptions

- The answer is asked for uncompressed and checked whole, its end included;
  a fill of the Worker checks only the start of a gzip answer.
- A refused answer is handed to the fill as it came, so the reason named is
  the Worker's. Both checks use one clock reading, so they agree.
- The metadata differs from a fill's in three values: `endpoint` is
  `region-build`, `storedAs` is `build-gzip` and `checked` is `full`. Nothing
  in the Worker or the client reads them; they are for a person who looks at
  an object.
- The answer itself is not changed: its own copyright notice (`osm3s`) stays
  in the body, and the Worker adds the licence headers when it serves it.

## Tests

`region-tile.test.ts`.
