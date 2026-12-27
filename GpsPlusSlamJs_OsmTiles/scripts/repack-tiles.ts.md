# `repack-tiles.ts`

## Purpose

Makes the brotli twins (`src/brotli-twin.ts.md`) of given tiles, about half the
size of the stored gzip files. The stored files are only read.

## Public API

```bash
# The cells of the project's own example places, in one line.
cells=$(pnpm --silent --dir ../GpsPlusSlamJs_OsmDemo run prefill --print-cells)
pnpm run tiles:repack --cells "$cells"           # dry run
pnpm run tiles:repack --cells "$cells" --apply
```

- `--parallel <n>` - tiles at a time, 4 by default. Node packs on 4 threads
  unless `UV_THREADPOOL_SIZE` raises it.
- The last line is the count of each outcome (`RepackCounts`). Exit code 0, 1
  when a tile failed, 2 on a usage error.
- `repackTiles(cells, bucket, run, say?, packer?)` - the loop.

## Invariants & assumptions

- **A dry run does all the work but the write**, so its sizes are the real
  ones. It reads the bucket itself with wrangler's login, not through the
  Worker, and costs none of the Worker's daily requests.
- **What is packed is unpacked again and compared byte by byte** before it is
  written, and only a complete Overpass answer gets a twin (`refused` counts the
  rest): a report deletes a partial one.
- The twin carries the tile's metadata (`osmBase` and the rest) and
  `sourceEtag`, the ETag of the file it was made from. A tile replaced during
  the packing counts as `overtaken`; one replaced after the check gets a twin
  the Worker does not serve.
- A twin that is up to date is skipped (`current`), so a stopped run is started
  again with the same command. After a refresh of a tile (30 days) the script
  has to run again for it; until then the gzip file is served.
- **It prints counts only.** A failure names the place in the given list, not
  the cell: the store has no list of its cells, and a log must not become one.
- Packing takes about 45 to 55 s of one core for a dense city tile.

## Tests

`repack-tiles.test.ts`, against wrangler's own local bucket and the real route.
