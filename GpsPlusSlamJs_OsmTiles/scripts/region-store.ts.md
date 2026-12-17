# `region-store.ts`

## Purpose

The folder a build writes and an upload reads: each tile under its storage
key (`osm/v3/<cell>.json.gz`) and `manifest.jsonl`, one line per tile.

## Public API

- `saveTile(folder, cell, tile, ms)` - writes the file, then its line.
- `readManifest(folder)` - the entries by cell; empty for a new folder.
  Throws on a damaged line that is not the last, and on a name that is no
  tile cell.
- `readTile(folder, entry)` - the bytes; throws when their SHA-256 is not the
  manifest's.

## Invariants & assumptions

- A manifest line is proof of a whole file: the file is written under another
  name, renamed, and only then listed.
- A line cut by a killed run is removed on the next read, and that tile is
  built again.
- One build at a time per folder, and one folder per extract.

## Tests

`build-region.test.ts` (resume after a cut line, a changed file refused).
