# `region-store.ts`

## Purpose

The folder a build writes and an upload reads: each tile under its storage
key (`osm/v3/<cell>.json.gz`) and `manifest.jsonl`, one line per tile and one
(`{"notKept":"<cell>"}`) per answer without elements that was not kept.

## Public API

- `saveTile(folder, cell, tile, ms)` - writes the file, then its line.
- `readManifest(folder)` - the entries by cell; empty for a new folder.
  Changes nothing, so it is safe while a build runs. Throws on a damaged
  line that is not the last, and on a name that is no tile cell.
- `saveNotKept(folder, cell)` - records such an answer.
- `readDoubts(folder)` - the cells that any build got without elements, kept
  or not, and the number of tiles whose line does not say (an older build).
  Reads and throws as `readManifest` does.
- `trimCutLine(folder)` - removes a last line without its end. Only the
  build calls it, before it writes.
- `readTile(folder, entry)` - the bytes; throws when their SHA-256 is not the
  manifest's.

## Invariants & assumptions

- A manifest line is proof of a whole file: the file is written under another
  name, renamed, and only then listed.
- A line cut by a killed run is ignored by readers and removed by the next
  build, which builds that tile again.
- The record of a cell without elements is never cleared, not even when a later
  build gets the cell with elements: that build skipped the tiles which the
  earlier database had cut.
- One build at a time per folder, and one folder per extract
  and per query schema version: an entry names the cell, not its key.

## Tests

`build-region.test.ts` (resume after a cut line, a read that
changes nothing, a changed file refused, the record of empty cells),
`region-store.test.ts` (a run killed while it trims, the lines of an older
build).
