# `world-cost.ts`

## Purpose

What the page has downloaded, as far as the browser tells it, for the perf
log's `world` section ([`world-trial.ts`](./world-trial.ts.md)).

## Public API

- `readDownloads(entries): Downloads`: sums `performance` resource entries:
  `bytes` over the line, the `files` whose size can be read, and how many are
  `unread`.

## Invariants & assumptions

- **A lower bound.** Another server's file has all its sizes at 0 unless that
  server sends `Timing-Allow-Origin`; those are counted as `unread`, never as
  free. A file from the cache has a size but no transfer and adds 0 bytes.
- The page's entries hold the page's own requests. A worker's (the city's map
  data) are in the worker's own list and are not in the sum; the log line says
  so.
- The browser keeps 250 entries unless told otherwise, so a long visit is cut
  off there.

## Examples

```ts
readDownloads(performance.getEntriesByType("resource"));
// { bytes: 5_400_000, files: 48, unread: 60 }
```

## Tests

- `world-cost.test.ts`: the sum, a cached file, a hidden size, a browser
  without the fields, and an empty list.

No test data required.
