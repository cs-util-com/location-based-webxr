# bench-net.ts

## Purpose

Downloads and their accounting for the benchmark: timed fetches, resource-timing summaries, and the injectable loader the methods use.

## Public API

- `DownloadRecord { label, bytes | null, ms, cached | null, files }`. `bytes` is the decoded body length for a `fetchBytes` record, and the bytes over the wire (or a cached file's body size) for a resource-timing summary.
- `ResourceLike`: the fields of a `PerformanceResourceTiming` the page reads.
- `errorText(e)`: `Name: message` for errors, `String(e)` otherwise.
- `formatBytes(n | null)`: B, KB, MB in powers of 1000; `-` for null.
- `summarizeResources(entries, prefix, label)`: all entries under a URL prefix as one record, or null if none. `bytes` is null when any entry hides its size (a cross-origin file without `Timing-Allow-Origin`); `cached` is true when nothing came over the network.
- `isDownloadError(text)`: a load error that is a download failing: either failure `fetchBytes` throws, or a runtime module that could not be fetched ("Failed to fetch dynamically imported module"). The measuring queue uses it so a model it cannot fetch is never taken for a lost GPU device.
- `fetchBytes(url, label, { fetch, now, lookup? })`: the body as bytes and its record; sent with `referrerPolicy: "no-referrer"`; throws `<label>: HTTP <status> for <url>` on a non-ok response, and `<label>: <error> for <url> (network error or CORS refusal)` when the request itself rejects.
- `LoadDeps { importModule, fetch, now, resources, caches? }`: what a method needs from the browser; tests pass fakes. `caches` is the Cache API (`model-cache.ts`), absent or null where there is none.
- `lookupIn(deps)`: the resource entry of one URL.

## Invariants

- Model files are fetched without a Referer. Hugging Face answers a `/resolve/` request whose Referer is a `*.workers.dev` origin (the preview deploys) with a 404 that has no `Access-Control-Allow-Origin`, so the browser only reports `TypeError: Failed to fetch`; the same request without a Referer redirects to a CDN that allows any origin. A plain `curl` sends no Referer, which is why it does not show the failure.
- No network access of its own: every call goes through the injected functions.

## Tests

`bench-net.test.ts`.
