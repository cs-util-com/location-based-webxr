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

- A dry run sends one `HEAD` per tile through the live Worker, and those count
  against its daily requests: see the README before one of a large region.
- `--limit <n>` - at most `n` puts; required with `--go`. A dry run ends there
  too.
- `--parallel <n>` - objects at a time, 8 by default.
- `--every-build-had-the-right-database` - the person's word for a folder that
  is refused without it (below).
- Warns when tiles are older than the Worker's refresh age (30 days).
- The last line is the count of each outcome (`UploadCounts`). Exit code 0,
  1 when a tile failed, 2 on a usage error or a refused folder.
- `uploadRefusal(doubts)` - the refusal's text, or undefined.
- `uploadTiles(entries, read, target, run, say?)` - the loop;
  `withTileBucket(use, { remote })` - runs `use` with the tile bucket, or with
  an empty local one (each caller says which); `bucketTarget(bucket)` and `publicTarget(fetch)` - what it runs against.

## Invariants & assumptions

- **A folder in doubt is refused, in a dry run too, before any request:** when
  any build of it got a cell without elements, kept or not. A database
  that does not hold the whole region shows itself that way, and it also cuts
  tiles that look whole. A region with open sea has such cells rightly
  and goes through with the flag.
- **A folder built before empty cells were recorded is refused the same way,**
  because nobody can tell from it; the flag lets it through. Its tiles stay
  valid and need no new build.
- A wrong database that covers every cell it was asked for at least in part
  leaves no such sign and is not noticed here. That includes a trial with
  `--cells` and a build that was stopped: a later build into the same folder
  keeps the cells they built.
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

`upload-region.test.ts`: the refusal also runs through the command itself, and
the put conditions against wrangler's own local bucket.
