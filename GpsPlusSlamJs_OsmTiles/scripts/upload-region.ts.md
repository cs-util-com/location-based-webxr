# `upload-region.ts`

## Purpose

Uploads a folder of built tiles to the tile bucket, without ever putting old
data over newer data.

## Public API

```bash
# Looks at every stored object through the public host and writes nothing.
pnpm run region:upload --tiles <folder>
# Writes at most five tiles.
pnpm run region:upload --tiles <folder> --limit 5 --go
```

- `--limit <n>` - at most `n` puts; required with `--go`.
- `--parallel <n>` - objects at a time, 8 by default.
- Warns when tiles are older than the Worker's refresh age (30 days).
- The last line is the count of each outcome (`UploadCounts`). Exit code 0,
  1 when a tile failed, 2 on a usage error.
- `uploadTiles(entries, read, target, run, say?)` - the loop;
  `bucketTarget(bucket)` and `publicTarget(fetch)` - what it runs against.

## Invariants & assumptions

- A stored object is replaced only when its `osmBase` is older than the
  tile's. One that names no data time is left alone.
- Each put is conditional on what the look saw (nothing there, or that very
  etag), so a fill of the Worker in between wins and is counted `overtaken`.
- No record of its own: a stopped upload is started again with the same
  command, and what is stored already counts as `kept`.
- Five failures in a row stop the run: then the login or the network is gone.
- `--go` reaches the bucket with wrangler's login on this computer, through
  the remote binding in `upload-region.wrangler.toml`. No key is read, kept
  or printed. `wrangler r2 object put` would not do: it cannot set the
  `osmBase` metadata that the Worker and the client read the data age from.
- **A client that holds a tile already does not see the new one.** Its cache
  expires nothing on its own. Only a raised `OVERPASS_SCHEMA_VERSION`
  reaches every client, because it changes every key.

## Tests

`upload-region.test.ts`; the put conditions also run against wrangler's own
local bucket.
