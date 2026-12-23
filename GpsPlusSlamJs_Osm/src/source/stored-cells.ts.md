# `source/stored-cells.ts`

## Purpose

The policy for map cells kept on the device: how old one may get, how much
room all of them may take, and the clean-up that deletes the oldest ones.

## Public API

- `STORED_CELL_MAX_AGE_MS`: 30 days. `createCityTileSource` passes it to the
  cache, which serves an older cell at once and refreshes it afterwards.
- `STORED_CELLS_MAX_BYTES`: 500 MB. Passed the same way.
- `trimStoredCells(store, { maxBytes, inUse })` resolves to a `TrimReport`
  (`removed` keys, `freedBytes`). Apps call the method of the same name on
  their `CachingSource`, which knows the cells in use: all it was asked for.

## Invariants & assumptions

- **It deletes map cells and nothing else.** The browser folder is shared: the
  rule table and the height tiles sit beside the cells, and an app may put
  something there that nobody can download again. An entry is a map cell only
  if its key is exactly `osm/v<number>/<cell>`, where `<cell>` is 15 lower-case
  hex digits, a valid H3 cell, and of the size this package fetches
  (`FETCH_RES`). Everything else is neither counted nor deleted, whatever its
  age or size.
- **A cell of an older schema version counts as a map cell.** Nothing reads it
  any more.
- **In doubt it deletes nothing**: a store without `listEntries`, a failing
  listing, a limit that is no number, an `inUse` that throws. A failing
  deletion ends the clean-up.
- **A deletion counts as done when the store does not throw.** The framework's
  browser store hides a failed one, so `removed` and `freedBytes` can say too
  much, and the clean-up can stop too early. The cells then stay above the limit
  by no more than those that could not be deleted, and the next visit lists what
  is really there and tries again. The adapter does not report success, because
  that would change its contract for every store to correct a number nobody
  decides anything on.
- **An entry without a usable size or time stays and is not counted**; the
  others are cleaned up as usual. One damaged file must not end the limit for
  good.
- **A cell in use stays**, even if the rest is then above the limit. `inUse`
  is asked before every deletion, because the user moves while it runs.
- **"Oldest" is the time of the last write**, not the age of the map data. A
  cell somebody still visits is written again once it is too old, so it moves
  to the end of the line.
- **`inUse` knows this page only, so the clean-up can delete a cell that another
  tab shows or has just stored.** That tab loses nothing it has read. When it
  reads the cell again it downloads it once, and stores it again. Without a
  network at that moment the read fails, as for a cell never stored, and a later
  one tries again. A list of cells in use shared by all tabs would save that one
  download and is not worth its upkeep.
- Both limits are first values and have not been measured on phones.

## Examples

```ts
const source = createCityTileSource(store, { userAgent });
// after the first picture:
void source.trimStoredCells();
```

## Tests

`caching-source.test.ts` ("two tabs over one store"): what a clean-up costs
another tab. `stored-cells.test.ts`: which cells go (oldest first, the limit, cells in use,
older versions), a list of foreign names that must survive, the same as a
property over random mixes, every "in doubt" case,
and a store that hides a failed deletion. The real browser store
is exercised by `opfs-osm-blob-store.test.ts` in the AppFramework and
`osm-tile-cache.test.ts` in OsmDemo.
