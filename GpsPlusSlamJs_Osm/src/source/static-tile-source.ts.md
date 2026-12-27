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
  - `quietLimitMs?` (20 s) - how long a request to the host may bring nothing
    new, headers and body alike, before it is given up (`quiet-limit.ts`).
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

- **404 or any other status**: this tile goes to `fallback` with the caller's
  options, at once. Nothing is remembered: the next tile asks the host again,
  which costs one short request.
- **A dead connection** (no headers within `quietLimitMs`, or a body that went
  quiet or broke off): the tile is asked for **once more**, on a new
  connection. On a lossy line that is most often all it takes, and the
  `fallback` is the slow way for exactly the large tiles that meet it. The
  second try is skipped when another tile found the host dead meanwhile, so
  tiles loaded side by side wait at the same time. The re-read of a bad file
  gets none. If it fails too, the tile goes to `fallback`. When a body stopped
  in either try nothing is remembered, also when the other try was silent: a
  host that sent headers a moment ago is there.
- **No answer** (a network error at once, or no headers in the first try and
  none in the second):
  the tile goes to `fallback`, and the host is not asked anything for
  `noAnswerMemoryMs`. A network error that comes at once gets no second try:
  going on costs no wait. This is the one memory left: without it a silent host
  would cost every tile two quiet limits. Any HTTP answer arriving
  meanwhile clears it, and a request whose silence was overtaken by another
  request's answer does not set it (the source counts the host's `answers`,
  and each request keeps the count it was sent at; a count, because a clock
  cannot order a send and an answer in the same millisecond).
  - A `speculative` request that failed at once does not set it either: a
    background refresh often meets a moment without a network, and the visible
    tiles after it would all go to the slower race. One that ran into
    `quietLimitMs` does set it: the host was silent for the whole limit, and
    the next visible tile would wait as long to learn the same. Both obey the
    memory, and an answer to either clears it.
  - The memory is measured on `monotonicNow`, so a corrected wall clock
    neither extends nor ends it, and it may start at any number. That clock may stand still while the device
    sleeps, which leaves the rest of the memory for after the sleep.
  - The same holds for a second try that failed at once: that is the phone's
    missing network, not the host. After a body that stopped, nothing is
    remembered; after a silent first try, that silence alone decides, with the
    answer count of its own request, so an answer to another tile meanwhile
    keeps the host open. A second try that was silent too replaces it.
  - A host that never answers costs two quiet limits (40 s) per memory. The
    memory is per `StaticTileSource`, so a consumer that builds one per load
    pays it once per load.
  - A host that goes silent in the middle of a load costs about three limits at
    most: the memory starts when the second try of the first tile asked for
    after its last answer runs out.

- **The `fallback` failed too**: the host is asked **a last time**, one
  request, also within `noAnswerMemoryMs`. The race mostly took half a minute or
  more and fails most often under load; the line or the host is often back by then,
  and a missing tile may have been stored. If the host still has nothing, the
  caller gets the fallback's own error (a `RateLimitedError` stays one).
  - A tile that asked the host itself gets none when the fallback failed within
    10 s: a fallback without a free slot refuses in 0 ms, and the same request
    again would cost a dead host's third quiet limit or bring a second 404. 10 s
    is the soonest a caller retries (below); that retry finds a dead host left
    alone, has not asked it, and so gets its last ask however fast the fallback
    fails. A gap of a few seconds would serve the 0 ms case as well; one above
    30 s would drop the last ask after an ordinary failed race.
  - Until the host answers, only one last ask runs at a time. Tiles loaded side
    by side fail side by side: the others wait for that one. No answer to it
    ends them all with their fallback's error. The first answer of the host, to
    it or to any other request, lets all of them ask at once, and a silence
    after that costs only its own tile. When a caller stopped it, which says
    nothing about the host, the next one asks and the others wait for that.
  - A last ask that met only silence stops the last asks of all tiles for one
    minute (for `noAnswerMemoryMs` when that is shorter), or until the host
    answers anything. Without that pause every tile
    of a load would wait another 20 s for a host that is gone.
  - A tile whose stored file was bad gets none: it would be the same download
    again.
  - Callers retry failed tiles after 10 to 120 s (`city/city-data.ts`, a page's
    prefetch), so within the no-answer memory: the last ask is what lets such
    a retry reach the host.

**Timings.** `transportMs` runs from the first request for the tile to its
last byte, a lost try, a failed race and a re-read included. `attempts` counts
the tries at the host, the re-read of a bad copy and one for the failed race:
1 for a tile that came at once, 2 after a lost try or when the re-read brought
it, 4 when the last ask brought it after two lost tries
and the race, 2 when it did so for a tile that found the host left alone.
`slotWaitMs` is 0. All durations are measured on `monotonicNow`; the wall clock
(`now`) is only the `fetchedAt` of an answer without a data time.

## Invariants

- **Never both at once**: the fallback starts only after the last request to
  the host for that tile has settled (the report of a bad file aside).
- **The public servers are never asked more often than without the second try
  and the last ask**: both ask only the host.
- **The fallback runs at most once per tile**, and a tile is delivered by
  exactly one of the two (property test over random host answers).
- **A stop by the caller ends in an `AbortError`**, never in a fallback, and says
  nothing about the host; also during the body read and the re-read, while the
  body of a 404 is discarded, with a reason of the caller's own, and when a
  request fails in the same moment.
  Whether it was one is asked of the caller's signal, never of the error's name:
  Chromium fails a body with an `AbortError` also when a time limit ran out.
- **Every request to the host has a quiet limit**, body included, composed with
  the caller's signal. **No request has a limit on its whole length**: a
  download that still brings bytes is not cut, however slow. One 3.5 MB cell took between 9 and
  42 s in five downloads on the same lossy line: a limit on the whole length
  would throw it away nearly complete on a slightly slower one, and ask slower
  servers for the same bytes.
- A body that fails while it is read (the stream dropped, or it went quiet) is
  an answer, not a silence: taking it for one would send every tile of a load
  to the race on exactly the slow links where the host is the faster path.
- The bodies of answers nobody reads are cancelled, and a rejected `cancel()`
  is ignored.

## Limits

- **A body that drips slowly has no cap.** A host or a line that sends a few
  bytes within every `quietLimitMs` keeps its tile waiting for as long as it
  does so, and the public servers are not asked meanwhile. This is deliberate:
  a cap on the whole download would also cut the slow but healthy ones (see
  the invariant above). The caller can stop such a tile with its `signal`.

## Why 20 s

Swept over simulated lines (2000 runs each, a 3.5 MB tile, two tries, then the
public servers), against one limit of 45 s on the whole download. It is a
model, not a measurement. Mean requests to the public servers per tile:

| line                         | 45 s, whole | 5 s   | 10 s  | 15 s  | 20 s  |
| ---------------------------- | ----------- | ----- | ----- | ----- | ----- |
| steady, 4 or 1 Mbit/s        | 0           | 0     | 0     | 0     | 0     |
| steady, 0.5 Mbit/s           | 3.200       | 0     | 0     | 0     | 0     |
| out for 0.5-3 s every 8 s    | 0.007       | 0.043 | 0     | 0     | 0     |
| out for 2-6 s every 15 s     | 0.029       | 0.865 | 0.021 | 0.001 | 0     |
| out for 5-12 s every 30 s    | 0.086       | 0.866 | 0.350 | 0.024 | 0.006 |
| out for 10-20 s every 60 s   | 0.115       | 0.596 | 0.290 | 0.088 | 0.086 |
| out for the first 25 or 35 s | 0 / 3.200   | 3.200 | 3.200 | 3.200 | 0     |
| dead host                    | 3.200       | 3.200 | 3.200 | 3.200 | 3.200 |

- 20 s is the smallest of the values that never asks the public servers more
  than the 45 s limit does on any of these lines.
- Two tries should stay below 45 s, or a dead host gets dearer than with that
  limit: 22 s is the upper bound, and 30 s would cost 60 s.
- **15 s would be right** if a dead host (30 s instead of 40 s) mattered more
  than a line that is out for its first 15 to 25 s.
- Not covered: headers that come later than 20 s after each of the two
  requests. A line that is out for its first 40 to 45 s is one such case, a
  host that needs longer than 20 s to its first byte is another. Such a tile
  goes to the public servers, where the 45 s limit would have waited it out.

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
  files (not JSON, no `elements`, a remark) with their re-read (also as an
  attempt in the timings), warning and report once per tile, the quiet limit in both tries, aborts at every stage, the
  checks of the base URL and of both durations, and the property test.
- `static-tile-source.weak-line.test.ts`: whole courses of a weak line in fake
  time, with the requests to the host and to the public servers counted: a
  slow download, a dead connection and its second try, a silence that an
  answer overtook (or did not) before a second try that failed at once, a
  silent second try after a body that stopped, a dead host met by tiles one
  after another, side by side and late, the last ask with its pause, its
  aborts, the fallback's error, several tiles that reach it at once, and a
  fallback that fails at once; every pair of failed tries and what it says
  about the host; no timer left when a load settles; a property test over
  random courses of both sides.
- `static-tile-source.routes.test.ts`: every request URL (read, re-read,
  report) built from the paths of `osm-tiles-routes.ts`.
- `GpsPlusSlamJs_OsmTiles/src/client-contract.test.ts`: this source against
  the Worker's real routes.
- `city/city-data.test.ts`: `createCityTileSource` with and without the option,
  and a background refresh without an answer in front of a visible tile.
