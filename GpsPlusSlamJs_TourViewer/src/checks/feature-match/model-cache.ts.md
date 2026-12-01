# model-cache.ts

## Purpose

Keeps a model file in the browser's Cache API between page loads, so the 46 MB SIFT + LightGlue model is downloaded once per phone, not once per page load. Every copy is checked before use, and the caller learns where the bytes came from and how long reading them took.

## Public API

- `CacheLike { match, put, delete }` and `CacheStorageLike { open }`: the parts of `Cache` and `CacheStorage` used; tests pass fakes.
- `MODEL_CACHE_NAME` (`feature-match-models-v1`): a new name drops every old copy.
- `ModelCacheDeps { fetch, now, lookup?, caches, cacheName? }`: `caches` is `globalThis.caches`, or null where the browser has none.
- `CachedModel { bytes, from: "cache" | "network", ms, record, notes }`: `ms` is the read time (cache or network), the check left out; `record` is a `DownloadRecord` (`cached: true` for a cache hit); `notes` says what went wrong with the cache, one line each.
- `cachedModelBytes(url, label, deps, check)`: the cached copy when it passes `check`, else the network (`fetchBytes`), stored when it passes. `check(bytes)` returns null for good bytes, else why not (the model's sha256 check).

## Invariants and defensive measures

- A cached copy that fails the check is deleted and fetched again ("cached copy refused, fetched again: ..."). A delete that fails then is logged as "model cache read failed: ..." too, and the network fallback goes on.
- Downloaded bytes that fail the check throw the check's text and are never stored.
- No Cache API, a cache that cannot be opened ("model cache not available"), a read that fails ("model cache read failed") or a store that fails ("model not stored in the cache", a full disk or a private window) never fail the load: it falls back to the network with a note.
- No network or cache access of its own: everything goes through `deps`.

## Example

```ts
const model = await cachedModelBytes(
  url,
  "SIFT LightGlue matcher",
  deps,
  sha256Check,
);
log(`model from ${model.from} in ${model.ms} ms`);
```

## Tests

`model-cache.test.ts`: a first load fetched and stored, the second read from the cache without a fetch, a bad cached copy deleted (`cache.delete` called) and refetched, a cache lookup or body read that throws falling back to the network with "model cache read failed", bad downloaded bytes thrown and not stored, no Cache API and a failing cache falling back to the network with a note.
