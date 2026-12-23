# `source/static-tile-source.ts`

## Purpose

An `OsmDataSource` that asks a static tile host (the `osm-tiles` Worker, see
`GpsPlusSlamJs_OsmTiles/README.md`) for a fetch tile with one request, and
hands the tile to a `fallback` source (the direct Overpass race) at once when
the host has no complete file for it. The host stores a missing tile by
itself, for later; this client neither asks for that nor waits for it. Opt-in
through `createCityTileSource(store, { staticTiles: { baseUrl } })`; the
library default is off.

## Public API

- `new StaticTileSource(options)`:
  - `baseUrl` - the host's origin; only its origin is used. RangeError when it
    is not an http(s) URL.
  - `fallback` - the source a tile goes to when the host cannot serve it.
  - `fetchImpl?`, `now?`, `monotonicNow?` - seams for tests.
  - `noAnswerMemoryMs?` (10 min) - how long the host is left alone after it
    gave no answer at all. RangeError when negative or not finite.
  - `requestTimeoutMs?` - the limit on each request to the host, body
    included; default the race's `DEFAULT_REQUEST_TIMEOUT_MS` (45 s).
    RangeError unless positive and finite.
- `fetchTile(tile, { signal?, speculative? })` - `OsmDataSource`.
  A `speculative` tile takes the same route, but a request of it that failed at
  once is not remembered ("No answer" below). The flag is forwarded to the fallback.
- `sourceId` - `static:<host>`; `attribution` - the OSM attribution.

## Behaviour

The host's paths (`osm/v{schema}/`, `report/v{schema}/`, `.json.gz`) and the
project's own host `OSM_TILES_BASE_URL` come from `osm-tiles-routes.ts`, which
the `osm-tiles` Worker imports too, so the two never spell a path apart.

`GET {origin}/osm/v{schema}/{tile}.json.gz`:

- **200**: the body is the Overpass answer (the browser has undone the host's
  `Content-Encoding`). It must be complete: JSON, an object, an `elements`
  array and no top-level `remark` with content (Overpass's mark of a partial
  answer; the host stores an operator's gzip answer on its head alone, so the
  reader is where a partial one is caught). It is parsed with
  `parseOverpassJson`, exactly like a race answer. `fetchedAt` is the answer's
  `timestamp_osm_base` (the data's age, so an old file never looks freshly
  fetched), else now.
- **200 with a bad file**: read once more with `cache: "no-cache"`, since the
  browser may hold an older copy than the host now stores; a good copy is
  served, a 404 goes to the race. Still bad: the race, plus
  - one `console.warn` line naming why (a remark bounded to 200 characters),
  - one fire-and-forget `POST /report/v{schema}/{tile}?etag=<the ETag of the
copy judged>`. The host checks the stored bytes itself before deleting
    anything. No ETag, no report; a failed or refused report is not retried.

  The re-read, the warning and the report happen once per tile per session,
  ring warms included: a warm is often the only read that sees a tile, as the
  cache in front keeps its result. The re-read's allowance is spent once it
  produced a verdict, not when the caller aborted it; concurrent reads of one
  bad tile can each make it, which `CachingSource` in front keeps rare.

- **404, any other status, or a body that breaks off**: this tile goes to
  `fallback` with the caller's options, at once. Nothing is remembered: the
  next tile asks the host again, which costs one short request.
- **No answer** (a network error, or no headers within `requestTimeoutMs`):
  the tile goes to `fallback`, and the host is not asked anything for
  `noAnswerMemoryMs`. This is the one memory left: without it a silent host
  would cost every tile the full time limit. Any HTTP answer arriving
  meanwhile clears it, and a request whose silence was overtaken by another
  request's answer does not set it (the source counts the host's `answers`,
  and each request keeps the count it was sent at; a count, because a clock
  cannot order a send and an answer in the same millisecond).
  - A `speculative` request that failed at once does not set it either: a
    background refresh often meets a moment without a network, and the visible
    tiles after it would all go to the slower race. One that ran into
    `requestTimeoutMs` does set it: the host was silent for the whole limit, and
    the next visible tile would wait as long to learn the same. Both obey the
    memory, and an answer to either clears it.
  - The memory is measured on `monotonicNow`, so a corrected wall clock
    neither extends nor ends it, and it may start at any number. That clock may stand still while the device
    sleeps, which leaves the rest of the memory for after the sleep.
  - A host that never answers costs one time limit (45 s) per memory. The
    memory is per `StaticTileSource`, so a consumer that builds one per load
    pays it once per load.
  - A host that goes silent in the middle of a load costs about two limits at
    most: the memory starts when the first request sent after its last answer
    runs out.

**Timings.** `transportMs` is the read's round trip, a re-read included;
`slotWaitMs` is 0. All durations are measured on `monotonicNow`; the wall clock
(`now`) is only the `fetchedAt` of an answer without a data time.

## Invariants

- **Never both at once**: the fallback starts only after the last request to
  the host for that tile has settled (the report of a bad file aside).
- **The fallback runs at most once per tile**, and a tile is delivered by
  exactly one of the two (property test over random host answers).
- **An abort is rethrown**, never turned into a fallback, and says nothing
  about the host; also during the body read and the re-read.
- **Every request to the host has a time limit**, body included, composed with
  the caller's signal.
  - **Why the read keeps 45 s and has no shorter limit of its own**
    (checked 2026-11-16): the limit covers the body, and the only numbers
    at hand are body sizes and bandwidths: a stored tile of 4.3 MB was read
    in 2.3 s on a good connection, and 3.1 MB at 2 Mbps takes about 12 s,
    so 4.3 MB at 1 Mbps takes about 34 s. A shorter limit would cut dense
    tiles on slow phone links and send them to the race, which then
    downloads the same bytes from a slower operator. Nothing measured
    supports a lower value, and the no-answer memory above already bounds
    the black-holed case to one limit per memory. A separate, shorter limit
    on the headers alone would be the safer cut, but needs a measurement of
    the host's header latency on phones first.
- A body that fails while it is read (the stream dropped, or a dense tile ran
  past the limit on a slow link) is an answer, not a silence: taking it for
  one would send every tile of a load to the race on exactly the slow links
  where the host is the faster path.
- The bodies of answers nobody reads are cancelled, and a rejected `cancel()`
  is ignored.

## Example

```ts
const source = new CachingSource(
  new StaticTileSource({
    baseUrl: "https://osm-tiles.csutil.workers.dev",
    fallback: new OverpassSource({ userAgent: "my-app (example.org)" }),
  }),
  store,
);
```

## Tests

- `static-tile-source.test.ts`: the stored tile and its age, a missing tile
  raced after exactly one read (waited for or speculative), a host error
  costing that tile only, the durations across a corrected wall clock, the
  no-answer memory (set by a timeout or a network
  error, skipped for a body that failed, cleared by a later answer, not set
  by an overtaken request, also within one millisecond, nor by a speculative
  one that failed at once or was stopped, but by one that timed out, and expiring, also across a clock jump), bad
  files (not JSON, no `elements`, a remark) with their re-read, warning and
  report once per tile, the request time limit, aborts at every stage, the
  base URL check, and the property test.
- `static-tile-source.routes.test.ts`: every request URL (read, re-read,
  report) built from the paths of `osm-tiles-routes.ts`.
- `GpsPlusSlamJs_OsmTiles/src/client-contract.test.ts`: this source against
  the Worker's real routes.
- `city/city-data.test.ts`: `createCityTileSource` with and without the option,
  and a background refresh without an answer in front of a visible tile.
