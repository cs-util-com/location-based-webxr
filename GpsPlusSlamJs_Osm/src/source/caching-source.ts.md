# `source/caching-source.ts`

## Purpose

Cache-first decorator around any `OsmDataSource`, backed by an injected
`OsmBlobStore`.

## Public API

- `CachingSource` implementing `OsmDataSource`.
- Options: `schemaVersion?`, `now?`, `monotonicNow?`,
  `onCacheMiss?(tile, { speculative })`, `writeTurn?()`, `maxAgeMs?`,
  `maxStoredBytes?`.
- `cacheKey(tile)` → `osm/v{schemaVersion}/{tile}`.
- `ensureTile(tile, { signal?, maxAgeMs? })`.
- `listCachedTiles()` → `FETCH_RES` (res-7) cell ids.
- `evictTile(tile)`.
- `trimStoredCells()`: deletes the oldest stored cells above
  `maxStoredBytes`, once per source (`stored-cells.ts`).
- `writesSettled()`: resolves when every fetched tile's write has ended.
- `REFRESH_RETRY_MS`: one hour, see the age limit below.
- `stats`: `{ hits, misses, staleRefetches, deduplicated, staleOnRateLimit, staleOnError, refreshes, refreshFailures, stores, storeMs, storeFailures }`.

## Invariants & assumptions

- **Keyed by the fixed H3 grid cell, never by the query bbox.** This is the
  single most consequential decision in the package's caching: a walking user
  generates a slightly different bbox every second, so a bbox-keyed cache hits
  zero percent of the time _while looking entirely healthy_ — unbounded network
  cost with no error to notice. A test drives 25 requests through one tile and
  asserts exactly one downstream call.
- **The schema version is in the key AND checked in the payload.** Belt and
  braces: a store shared between package versions could return a v1 blob under a
  v2 key after a manual migration.
- **Cache-first, and how old a tile may get is the consumer's policy.** A bare
  `CachingSource` never expires anything. "Indefinitely" is too strong for a
  UI, which would show a building demolished two years ago, so there are two
  limits, both on the age of the data (`fetchedAt`). A tile dated further
  ahead than the limit counts as old too: it was stored while the clock was
  wrong.
  - `maxAgeMs` of the source is for an app: all its tiles, the same limit, and
    nobody waits (next point). `createCityTileSource` sets it to 30 days.
  - `maxAgeMs` of a call (`ensureTile`, `loadTiles`) replaces it for that call:
    the caller waits for the refetch of an older tile, every time.
- **An old tile is served at once and refreshed afterwards** (the source's
  `maxAgeMs`). Fetching first would make a visitor with a weak network wait
  through the host's time limit and every retry for a city the device holds.
  - The read is an ordinary cache hit. The new data is for the next read; a
    view that shows the old tile is not told.
  - The refresh waits for `writeTurn`, so it does not start while a build runs.
    A `WriteHold` gives way after 30 s, to a refresh as to a write, but a
    refresh then still waits until no caller waits for a download.
  - One try per tile and `REFRESH_RETRY_MS`, counted from the planning and
    again from the answer. Without that pause every read would download again
    while the network is dead, or while the tile host still answers with old
    data (it refreshes a tile only after someone asked for it). It is measured
    on `monotonicNow`, so a corrected wall clock neither ends nor extends it.
  - A refresh that brings older map data changes nothing (next point). The kept
    tile is still too old, so it is asked for again after the pause, or on the
    next visit: at most one background request per tile and hour.
  - A failure changes nothing for anybody: the old tile stays, and only
    `stats.refreshFailures` tells.
  - It never calls `onCacheMiss`, and no caller's abort reaches it.
- **Newer map data is never given up for older.** Servers lag behind each other,
  so any download could undo a change of the map. One rule for every way past
  the cache (a missing tile, a call with its own `maxAgeMs`, a refresh, a caller
  that joins one of them): an answer whose `osmBaseTimestamp` is before the
  stored tile's is not stored, and a caller that holds the newer tile gets that
  one, because it is what the next read returns.
  - The same time replaces the stored tile: the server confirmed the data, so
    its age counts from now.
  - So does an answer when one of the two times is missing or unreadable, and
    when the stored time is still ahead of the clock: believed, it would keep
    every later answer out.
  - The caller's `timings` stay those of the download it waited for
    (`servedBy: "network"` or `"joined"`), whichever copy it gets.
  - The kept tile is as old as before, so a call with its own `maxAgeMs`
    downloads again each time until a server has caught up.
  - Any answer calls off a refresh of the tile that still waits: it was planned
    for a copy that is replaced now, or would ask for the same older data again.
  - **Two tabs over one store.** The stored tile is compared twice: the copy this
    source read, when the answer arrives, and the store's own copy, read again
    right before the write. So what another tab stored during the download stays.
    The caller still gets its answer, which is newer than what it held; the next
    read after the write returns the store's.
    - This narrows the gap between two tabs and does not close it, because
      `OsmBlobStore` has no transaction. The gap is the time from that second
      read to the end of `put`: reading the stored text and writing the new
      one, plus one decode in the rare cases of the next point. With nothing
      stored it is the write alone.
    - **The second read does not decode the stored tile**; it takes the time
      from the end of the text (`stored-tile-text.ts`). That alone decides when
      it says "not newer", because the text is overwritten then in any case.
      Otherwise the text is decoded: when it would be kept, since a broken entry
      that was kept would shut out every later answer, and when it does not end
      in a time (a tile without one). See "What a decode costs".
    - An answer without a readable time replaces whatever is stored, so the
      second read is left out.
    - Lost in it is one newer copy of public map data, nothing of the user's. The
      older copy stays until a refresh replaces it: at the latest once it is
      older than `maxAgeMs`, and in a source without that limit until a caller
      brings its own.
- **A visible download does not wait behind a refresh.** Four things see to it:
  - The refresh passes `speculative: true`. For the Overpass client that means
    one request per tile and not a race of two, so the second place and the
    second rate-limit slot stay free; the rate limit applies as to any
    request. For the tile host it means that a refresh that fails at once
    does not close the host for the visible tiles after it.
  - Refreshes run one at a time. The client has two places
    (`maxConcurrent`), which two speculative tiles would fill.
  - The flag does not give back the one place a refresh holds, for minutes when
    all operators are slow. So a refresh does not start while a caller that is
    not `speculative` waits for a download; it takes a new turn afterwards.
  - The running refresh is aborted when such a caller begins to wait, also when
    it joins a background download that is already queued. The Overpass client
    frees the refresh's place in the abort itself, so the download is raced as if
    there had been no refresh. The refresh's try for this hour is spent; the
    tiles still waiting get theirs.
- **`fetchedAt` is preserved through the cache**, so provenance describes when
  the data was retrieved rather than when it was last read.
- **A refetch that a caller waits for (its own `maxAgeMs`) and that fails serves
  the old tile, whatever the reason**: no network, a server error, a refused
  slot. Rethrowing would make `loadTiles` report the tile as missing and the
  caller draw nothing while a usable copy sits in the store. A refusal is counted as `staleOnRateLimit`, anything else
  as `staleOnError`, and `servedBy` names the same two.
  - With an EMPTY cache the error still propagates: "not fetched yet" is an
    answer a caller must be able to tell from "no data here".
  - A caller's own abort still propagates to that caller.
  - Each caller gets the old tile it read itself. So a refresh needs to keep
    only the names and data times of the waiting tiles, not their features, and a
    caller that joins it still has something to fall back to.
  - The old tile comes after the inner source has given up, with its retries.
- **A corrupt entry is a miss, never a throw.** Truncated writes, quota eviction
  mid-write and lying backends all happen. The cost of being wrong is one
  refetch; the cost of throwing is a permanently poisoned tile.
- **A throwing store is also a miss** — quota-exceeded and permission-revoked
  both throw on read.
- **Concurrent misses for one tile make one downstream call.** The inner
  source's own dedup only helps if the inner source has one; a `FixtureSource`
  or a future PMTiles source may not.
  - Via [`InFlightRequests`](./in-flight-requests.ts.md), so joined callers do
    not share an `AbortSignal`. The inner source therefore receives an internal
    signal rather than the caller's — the tests assert cancellation still
    reaches it, and that one caller's abort leaves the other's tile alone.
- **`speculative` is FORWARDED, not swallowed** (2026-09-22). Caching itself
  has no opinion - a speculative tile is stored and served exactly like any
  other, which is the whole point of warming one - but this decorator is the
  only thing between the demo's prefetch queue and the Overpass client, so
  dropping the flag here would silently un-exempt every background ring warm
  and no test would fail. It travels `fetchTile` -> `EnsureOptions` ->
  `fetchAndStore` -> the inner source.
- **`onCacheMiss` reports a caller that goes past the cache** (missing,
  unreadable, or older than the call's own limit), once per such caller and before the inner source
  is asked, with that caller's own `speculative` flag: the caller now waits
  on the inner source. A caller whose signal was aborted during the probe is
  not reported, because it never waits on that download. A foreground caller
  that joins a background warm already in flight is reported as foreground:
  it is waiting on that download too. Never called for a hit or a refresh, so an app can
  tell a download from local work (OsmDemo's loading overlay does exactly
  that). A throwing listener is swallowed; it must not cost the caller its
  tile.
- **The tile first, the write later.** A fetched tile is returned at once;
  turning it into a string and storing it (hundreds of milliseconds for a
  dense cell) waits for `writeTurn` (`deferred-writes.ts`, default: the next
  task). An app that builds something from the tile passes a `WriteHold` and
  holds it while it builds.
  - Until the write has ended the tile is served from memory, as a hit, so a
    second request downloads nothing. A request whose store read was running
    when the tile arrived looks there again before it asks the source.
  - A failed write costs the cache entry only: it is counted
    (`storeFailures`) and warned about once per source. A store that hides the
    failure (`osm-blob-store.ts.md`) makes it count in `stores` instead.
  - A page closed before the write loses that entry and downloads it again.
  - `listCachedTiles` names what the store holds, so not a tile still waiting.
    `evictTile` drops a waiting write, or waits for one in progress, and calls
    off the tile's refresh.
- **Nothing is deleted unless the app asks.** `trimStoredCells` runs only when
  called, once per source, after the waiting writes. It keeps every tile this
  source was asked for, one that is being refreshed included, because the app
  may be showing it: an app that has one
  source and calls this after its first picture need not say what it draws.
  What may be deleted at all is `stored-cells.ts`'s rule.

## What a decode costs

Why the second read avoids it. Median of 41 runs of `JSON.parse` on the stored
text, Node 26 on a 2.1 GHz Xeon, and the same number for a phone that is 4 or 8
times slower. The limit for work that blocks the thread is about 10 ms. The
first row is the package's largest fixture, a small part of a real cell; the
others repeat the elements of all fixtures with new ids.

| Stored text      | Here   | 4x slower | 8x slower |
| ---------------- | ------ | --------- | --------- |
| 1.28 MB, fixture | 7 ms   | 27 ms     | 54 ms     |
| 0.26 MB          | 1.4 ms | 6 ms      | 11 ms     |
| 1.0 MB           | 5 ms   | 19 ms     | 39 ms     |
| 3.8 MB           | 19 ms  | 76 ms     | 151 ms    |
| 8.0 MB           | 63 ms  | 251 ms    | 501 ms    |
| 18 MB            | 130 ms | 518 ms    | 1036 ms   |

- `isTileResult` takes under 0.01 ms at every size: it looks at five members and
  not at the features. The look at the end of the text takes about as little.
- Both slowdowns lead to the same conclusion from about 0.5 MB on: worth
  avoiding. Below that the factor decides (0.26 MB is under the limit at 4 and
  over it at 8). A device as fast as this machine would pass the limit only
  above about 2 MB. Dense city cells are near 20 MB.
- The factors are assumed, not measured on a phone.
- A sibling key with the time was the other way. It can disagree with its tile
  when a write is cut off between the two, tiles stored earlier have none, and
  the clean-up and `evictTile` would have to delete it too. The end of the text
  is written with the tile, so it cannot disagree.
- What stays is reading the text from the store, and the one decode that every
  read of a stored tile makes.

## Tests

`caching-source.test.ts` — the cache key (including the 25-request walking-user
regression and both schema-version guards), cache-first behaviour, staleness
policy per call (the old tile served when the refetch is refused or fails, with
the empty-cache and abort cases), the refresh of an old tile (no wait with a dead
network, the hold, new data for the next read, older map data not kept, one try an hour, clock jumps, silence on
failure, one at a time, giving way to a visible download), the newer map data on
every other way past the cache (each case of the rule, the timings, a shared
download, a refresh that still waits), the later write (held,
slow, failing, evicted, and a second request in each gap), the clean-up, two tabs
over one store (the clean-up, and a download that ends after the other tab
stored), the look at the stored copy before a write (how often a tile is
decoded, no read for an answer without a time, a tag with the time's name, a
cut-off text, the time in another place),
five
corrupt-entry shapes plus a throwing store, eviction, decorator transparency, and
`onCacheMiss` (hit silent, miss before the inner call, the speculative flag, a
foreground joiner, a stale refetch, a caller aborted during the probe, a
throwing listener).

## `timings` — and the two rules a reader would not guess

This decorator fills `OsmTileTimings` (see `osm-data-source.ts.md`) on every
path, and two of its behaviours are invariants rather than details:

- **Timings are STRIPPED before `store.put`.** The write serialises the whole
  result, so a `timings` left on it would be persisted into OPFS and replayed on
  every later hit — the warm path would report the originating network's
  `transportMs` forever, and parse (the term a click-path timing breakdown hunts)
  would be measured on the wrong path entirely. This is the single most
  consequential line in the file and it is one keystroke from being wrong with
  no error to notice; `tile-timings.test.ts` asserts the stored blob has no
  `timings` key.
- **The joiner copy lives HERE, not only in the inner source.** This class runs
  its own `InFlightRequests` and dedups FIRST, so in the demo's wiring the inner
  Overpass client sees exactly one caller and its joiner branch never runs. The
  first implementation put the copy only there, which made it dead code in
  production: two colliding refresh passes were both told the click cost a full
  network fetch.

Per path:

- **Hit** — `servedBy: "cache"`; the OPFS read is `transportMs`, the blob's
  `JSON.parse` is `decodeMs`, and `parseMs` is **genuinely 0** because
  `parseOverpassJson` never runs.
  A tile served from memory before its write has zeros throughout.
- **Miss / refetch**: the inner source's timings, plus `probeMs` for the cache
  read that did not serve the answer. The write is no part of any delivery
  (nobody waits for it); `stats.stores` and `stats.storeMs` count it. On a
  large blob a stale probe is the second-largest term on that path; unattributed
  it would surface in the residual looking like an unenumerated stage.
- **Joined** — `joinedMs` **plus `probeMs`**. The joiner runs a full
  `readCachedTimed` before it discovers there is a request to join, and the join
  clock starts after that, so the probe needs carrying explicitly or it belongs
  to no stage: a missing one shows up downstream as click-level residual rather
  than as a lost measurement.
- **Stale-on-rate-limit and stale-on-error**: a `servedBy` each, with `probeMs` carrying the real
  cost. The zeros beside it are true (no request went out), which is only
  readable because `servedBy` says which path produced them.
