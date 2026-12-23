# `build-region.ts`

## Purpose

Builds every tile of a region in advance, from a local Overpass server
(`region-overpass.sh`) into a folder that `upload-region.ts` reads.

## Public API

```bash
pnpm run region:build --poly <file.poly> --out <folder>
```

- `--poly` - the extract's own polygon, published next to the extract.
- `--out` - the folder, new or of a stopped run with the same extract. After a
  wrong database it must be a new one.
- `--endpoint <url>` - `http://127.0.0.1:12345/api/interpreter` by default.
  An address that is not this computer is refused: a region is thousands of
  requests, which the public servers must never get from here.
- `--parallel <n>` - requests at a time, 4 by default.
- `--cells <cell,cell>` - only these, all of them inside the region.
- `--allow-empty` - keeps tiles without elements, for a region that has such
  cells (open sea).
- Prints each failed cell with its reason, then one JSON line over the whole
  folder: tiles, and median, 95th percentile, worst and sum of the
  milliseconds and of the gzip and raw bytes. Exit code 0, 1 when a cell
  failed, 2 on a usage error.
- `buildCells(...)` - the loop; `spread(values)` - the statistics.

## Invariants & assumptions

- Resumable: a tile the manifest names is not asked for again. A failed cell
  is asked three times, then reported; starting again asks only for those.
- A tile without elements is counted, not kept, and makes the exit code 1,
  unless `--allow-empty`. Nothing else ties the polygon to the extract the
  server holds, and a wrong or empty database answers every cell that way.
  Switzerland's 7874 cells have none.
- Cells that a wrong database covers in part look whole and are kept, and a
  later build with the right one skips them. So the folder records every cell
  without elements, kept or not, and `upload-region.ts` refuses the folder
  until a person confirms the database.
- Every answer passes the Worker's own checks (`region-tile.ts`).

## What a built tile can lack

- Edits after the extract's data time, which the tile states as its
  `osmBase`.
- Objects of an extract that was cut without completing them. A relation
  that reaches over the border has its far members only when the extract's
  maker kept them, so check that a new source does.
- Cells on the border of the region, which are not built at all
  (`region-cells.ts`).

## Tests

`build-region.test.ts`.
