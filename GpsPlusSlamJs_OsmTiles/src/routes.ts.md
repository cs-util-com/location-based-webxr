# `routes.ts`

## Purpose

The Worker's HTTP surface. One request, "give me cell X": a stored tile is
served to everyone, and a missing one is answered `404` at once and, when an
app asked, filled by the store itself afterwards. The report endpoint, the
one door to deleting a tile, is guarded. There is no list of stored tiles
(below).

## Public API

- `handleRequest(request, deps)` with `RouteDeps { env, now, waitUntil }`:
  - `GET|HEAD /osm/v<schema>/<cell>.json.gz` - the stored file. A gzip
    object (an operator's gzip answer, or a tile of the earlier fill, which
    compressed itself) is sent with `Content-Encoding: gzip` and
    `encodeBody: "manual"`; a raw object as a plain response without
    `Content-Encoding`, which the edge compresses per client (gzip, br or
    zstd; its ETag may then reach the browser weak, `W/"..."`). Both with
    `Access-Control-Allow-Origin: *`,
    `Cache-Control: public, max-age=86400`, `ETag`, `X-Osm-Base` (data age), and the licence
    notice: `Link: <https://www.openstreetmap.org/copyright>; rel="license"`
    and `X-Data-License: ODbL-1.0; (c) OpenStreetMap contributors` (both
    exposed to scripts). The fill time is not sent, so neither is
    `Last-Modified` (R2's upload time is the fill time to the second).
    Every tile answer carries `Vary: Accept-Encoding`.
    Read from R2 on every request. A missing or invalid cell is a `404` with `no-store`,
    **never cached**, so a tile filled a minute later is visible at once.
    A `GET` (not a `HEAD`) of a missing tile, or of one whose data is older
    than 30 days, also queues its fill or refresh when its `Origin` is
    allowed (any `https://<name>.csutil.com` or
    `https://<name>.csutil.workers.dev`, where `<name>` is one label of
    letters, digits and hyphens and no port follows, or `http://localhost`
    and `http://127.0.0.1` on any port); without one it only reads. This runs in `waitUntil`, after the answer, so it never slows
    the visitor. Failures go to the private bucket. In this order, each "no"
    dropping the ask until the next GET of the cell:
    1. the per-IP rate limit. The key is `rateLimitKey(ip)`: an IPv4
       address as is, an IPv6 address by its /64 (`2001:db8:1:2::/64`),
       since one host is given a whole /64, and a v4-mapped IPv6 address
       by its IPv4 address;
    2. the cell's failure backoff (a running fill has a record too);
    3. the cell already pending: one message per cell;
    4. the backlog at `MAX_PENDING_FILLS` (28 by default);
    5. the day's upstream cap;
    6. otherwise a pending marker and a queue message. When either fails,
       the marker is removed again.

    A map asks for seven cells at once (the visitor's and its six
    neighbours), so the limit (20 a minute) covers two cold visits of one
    address and the backlog four. What does not fit is not lost: the cell
    is still missing, so the next GET asks again. The checks are read,
    then written, so GETs arriving together can overshoot the backlog or
    send a cell twice; the serial consumer finds the second one stored,
    and the daily cap is the bound that holds.

    **A brotli twin** (`brotli-twin.ts.md`) goes out in the stored file's
    place when `BROTLI_TWINS` is `on`, the client's own `Accept-Encoding`
    names `br`, and the twin was made from the file stored now. It is sent as
    it is with `Content-Encoding: br` and the stored file's headers. Its ETag
    is that file's in the weak form (`W/"..."`: the same data in other
    bytes), so a report of a tile read from a twin names, verifies and
    replaces the stored file. No twin, one of an older file, or a failed read
    of it: the stored file. No stored file: `404`, whatever twin is left. A
    `HEAD` always describes the stored file.

  - `POST /report/v<schema>/<cell>?etag=<ETag read>` (and its preflight) -
    a viewer found the stored tile bad (not JSON, no elements array, or a
    top-level `remark`). In this order:
    1. the same origin allowlist (`403`), cell validation
       (`400`) and per-IP limit, under its own key `report:<key>` (the
       same `rateLimitKey`) so reports
       and fills do not share one budget (`429`);
    2. no `etag`: `400 {status:"invalid-etag"}`;
    3. no tile: `200 {status:"missing"}`;
    4. the named ETag (weak form accepted) is not the stored one, i.e. the
       tile was already replaced: `200 {status:"stale"}`;
    5. the verify memo names the stored ETag:
       - `started` less than 15 minutes ago (a verify may still run):
         `202 {status:"checking"}`;
       - `started` longer ago (the runtime killed that verify, and would
         again), or `good` less than 7 days ago (the verify cannot settle
         this report): a refetch, below;
       - `good` and older: verified again, as if there were no memo;
    6. a verify of this same object already open (a fresh
       `state/verifying/<cell>` marker naming this ETag):
       `202 {status:"checking"}` and nothing sent, so a burst of reports
       of one tile costs one message;
    7. the day's verifies spent (`DAILY_VERIFY_CAP`, default 50):
       `503 {status:"cap"}` until the UTC day ends;
    8. other cells' open verifies at `MAX_OPEN_VERIFIES` (8):
       `503 {status:"busy"}`, `Retry-After: 60`, nothing sent, so forged
       reports spread over many cells cannot fill the serial queue in
       front of the fills;
    9. one token of the limiter budget all reports share, key
       `report:all` (the binding's rate, 20 per 60 s per location), else
       `429`, `Retry-After: 60`, nothing sent. It is taken right before
       each of the two queue sends (this verify and the replace below)
       and nowhere else, so repeats that queue nothing (`checking`,
       `backoff`, an already pending replace) and junk reports cannot
       drain it for the real ones. The cost of that: a junk report naming
       the current ETag runs a few storage reads and one list of the open
       verifying markers (steps 3-8; the list is an R2 Class A operation,
       the costlier class, the reads Class B) before any shared bound,
       though no Queues operation; the per-IP limit bounds it, per address
       (per /64 for IPv6), so it does not bound a caller with many
       addresses;
    10. otherwise the verifying marker (with the ETag), then a `verify`
        message to the serial queue: `202 {status:"checking"}`; a queue
        failure removes the marker again and is `503 {status:"unavailable"}`.
        The consumer clears the marker when the verify ends; a marker older
        than 15 minutes (a lost or killed run) no longer counts.

    The refetch (`replace`) is bounded like a fill and further: the
    cell's failure backoff (also the day after a refresh that brought
    nothing newer) `503 {status:"backoff"}`; a replace of the cell
    less than 24 h ago (`REPLACE_MIN_GAP_MS`) `503 {status:"backoff"}`
    with `Retry-After` naming the rest of the gap; the cell already
    pending `202 {status:"replacing"}` without a second message; the
    day's upstream cap, or its replace share (`DAILY_REPLACE_CAP`, a
    third of the upstream cap by default), `503 {status:"cap"}`; a full
    backlog `503 {status:"busy"}`; the shared `report:all` token (step
    9), else `429`; otherwise a pending marker and a
    `replace` message, `202 {status:"replacing"}`. A replace does not
    raise the cell's bad count (a report is no evidence the tile is bad),
    and it never deletes: the old file serves until the new one is
    stored.

    **The per-cell bounds are sequential, not atomic.** The memo, the
    verifying marker, the backlog count and the pending marker are each
    read, then written: two reports of one cell arriving together can both
    pass and send two messages. The serial consumer makes the second one
    cheap (a memo hit, a `stale` or a `too-soon`), and the shared
    `report:all` budget bounds how many such races a burst can start.
    **A report never deletes anything itself.** The consumer verifies the
    stored bytes (`verify-tile.ts`) and deletes only a bad tile. Deleting on
    report would let any script with a forged `Origin` delete every stored
    tile for one request each, and each refill costs the volunteer
    operators; counting reports from distinct IPs is defeated by cheap IP
    rotation. A verify costs Worker CPU only, never an upstream request,
    and is bounded by the per-IP limit and the daily cap. A report the
    verify cannot settle does cost an upstream request (the replace), at
    most one per cell per day and within the replace share. A good tile is
    never deleted on a report, however many arrive; at worst it is
    refetched once a day.
    **A report answered `429` is not retried.** The client marks a tile
    reported before it sends the report, once per tile per session, so a
    wave of distinct bad tiles that exceeds the per-IP or the shared
    budget loses the reports past it for that session. That is
    deliberate: the client's direct race keeps every such tile usable,
    and a retry would only add load to a host that is already limiting.

  - `GET /` - what the service is (its paths built from the schema version,
    as the routes are), the ODbL notice naming the OpenStreetMap
    contributors, and the source repository.
  - `<schema>` is the query schema version; the paths come from the Osm
    package's `source/osm-tiles-routes.ts`, which the client builds its
    URLs from too. A path of another version is an ordinary `404`.
  - Anything else `404`; a wrong method `405`.
- `rateLimitKey(ip)` - the limiter key above; an address it cannot read
  is kept as it came, never folded into a shared key.
- `isAllowedFillOrigin(origin)`; `dailyUpstreamCap(env)` (the
  `DAILY_UPSTREAM_CAP` var, 300 when unset or invalid); `dailyReplaceCap(env)`
  (the `DAILY_REPLACE_CAP` var, a third of the upstream cap when unset or
  invalid); `dailyVerifyCap(env)` (the `DAILY_VERIFY_CAP` var, 50 when
  unset or invalid); `maxPendingFills(env)` (the `MAX_PENDING_FILLS` var, 28
  when unset or invalid; the consumer's bound on held messages too).

- `recordRequestError(env, now, kind, error, cell?)` overwrites
  `state/last-request-error` with the failure time in epoch milliseconds
  (`at`), message kind, validated cell and up to 512 characters of error
  text. For example, a refused verify records `kind: "verify"` without its
  ETag. Unexpected `fetch` and `background` errors omit the cell. The last
  successful write wins. A failed write leaves the response unchanged.

## Invariants & assumptions

- Keep the routes and their background work silent. Each log line carries
  the request event, which can link an IP address to an area. The per-IP
  limiter can echo its key, so its errors get a fixed description. The
  queue and bucket receive no visitor address.

- **No list of stored tiles.** A fill follows a viewer's GPS, so a stored
  cell (about 5 km2) can be the area around someone's home; its six
  neighbours are stored too, which blurs the place but does not hide it. A public list
  with dates would show every such place in one request; without it,
  finding an unknown place takes one probe per cell, millions of them. The
  old `/osm/v3/manifest.tsv` path is an ordinary `404`, and the licence
  notice travels on every tile instead.

- **The origin check is a hotlink guard only**: any non-browser client can
  send any `Origin`. The bounds that hold against a determined caller are
  the per-IP limit (approximate: Cloudflare counts per location; per /64
  for IPv6) and the
  daily cap the serial consumer keeps. Both are the same for every allowed
  address: no bound is kept per app, so a further app shares the day's
  budget with the others. No app is named in the list, so a new one under
  `csutil.com` gets its missing areas stored without a change here.
- A `404` is all a client learns: whether the fill was queued is not said,
  and the client takes its direct Overpass race at once.
- An older client may still send `POST /fill/v<schema>/<cell>`; the path is
  gone and answers the ordinary `404` with open CORS, which that client
  takes as a refusal and races. Its GET has already queued the fill.
- **The client's `Accept-Encoding` is `request.cf.clientAcceptEncoding`.** The
  edge overwrites the header itself with `gzip, br` for every client. Without a
  value in `cf` no twin is served.
- **A client that reads no brotli gets the stored gzip file**, not the twin
  unpacked. One that names no encoding gets that file unpacked by the edge.
- **Tile and twin are read at once.** Measured at one edge location (48 requests
  per arm, alternating, dense city tiles): 5 to 8 ms more to the first byte than
  one read, with or without a twin; a `head` first costs about 30 ms more where
  its guess is wrong. With `BROTLI_TWINS` off, or for a client without brotli,
  there is no second read.
- `encodeBody: "manual"` passes the stored gzip through; without it the
  runtime would compress the body a second time under the same header.
  Node's `Response` ignores the option, so the test checks the init the
  route hands to `Response` rather than the bytes.
- **A custom domain goes on the Worker only, never on the bucket**: a
  `routes` (or `custom_domain`) entry in `wrangler.toml`, after which the
  client's base URL option changes and the code does not. The main
  reason: a bucket domain serves every object in the bucket, and the
  bucket also holds the Worker's `state/` objects (`failures/`, `daily`,
  `verified/`, `verifying/`, `pending/` and `state/last-request-error`), which would become public. A
  domain on the R2 bucket would also serve the tiles without this Worker: no licence
  headers, no CORS, no `X-Osm-Base`, and the stored gzip without the
  manual-encoding handling, so the paths being the R2 keys does not make
  the two equivalent.
- **No Cache API in front of R2**, measured on the deployed Worker: `caches.default`
  kept the stored gzip as plain content and gzipped it again on every hit
  (3,116,006 bytes went out as about 3,123,200; a client decoding once got
  gzip, not JSON), also when the hit was re-wrapped with `encodeBody:
"manual"`. R2 alone served the 3 MB Cologne tile in 1.5-2.0 s to one
  client in Germany, the same as the cache. Browsers still cache for a day.
  An edge cache belongs with a custom domain (a Cache Rule), measured again
  there.

## Tests

`routes.test.ts` also checks every route for console calls with working
and failing bindings, the single overwritten failure record, a limiter
that echoes the address and a refused verify with a CORS-readable 503.
Both queues clear the marker before recording a failed send so a stalled
diagnostic cannot keep a backlog slot occupied.

`routes.test.ts`: the limiter key for IPv4, IPv6 spellings of one /64,
v4-mapped addresses and unreadable input, with a property that two
addresses share a key exactly when their first 64 bits match; every route and refusal, the pass-through bytes and
`encodeBody: "manual"`, the uncached 404 answered before its fill is queued, the licence headers on GET and
HEAD, no fill time or `Last-Modified` sent, the manifest path answering 404, the service text
following the schema version (another version 404), the fill of a missing
tile (seven at once, only for a GET with an allowed origin, one message per
cell, the limit, the backlog and its var, failure backoff, the daily cap, a
queue failure recorded and its marker removed, the next GET asking again), one
refresh per old tile under the same bounds, the old fill path answering 404, CORS for
both sides (a report from another app is answered with its own origin),
look-alike origins, a property that only the three listed
origin shapes are ever allowed, a raw tile served without `Content-Encoding`
or manual encoding, and the report endpoint: one verify queued for the named
object and nothing deleted, a weak ETag matched, stale, missing, verified,
cap, every guard (its own limiter key), the preflight, a queue outage
(its marker removed), a good memo answered with a replace (and an old one
verified again), a `started` memo answered checking or, once old, with a
replace, the replace's bounds, the shared `report:all` token taken by a queued
verify and a queued replace only (never by an open or running verify's
repeat, a replace in either backoff or already pending, and a spent
budget sending nothing), one message per open verify of an object, a stale
marker sending again, the open-verify bound, and
a property that no sequence of reports, run through the real verify and
refetch steps over days with the upstream up or down, removes a good
stored tile.

The twin block: served as it is with the stored file's headers, never to a
client without brotli, not with the switch off (and then not read), not when
made from another file, missing or unreadable, a `404` once the stored file is
gone, the refresh still asked for, `Vary`, and a report of a twin's ETag that
verifies the stored file.

`client-contract.test.ts`: the Osm library's `StaticTileSource` against
these routes, one test per path it uses: a stored tile read, a missing tile's
one read queuing its fill, a bad tile's report queuing a verify.

`routes.escape.test.ts`: the path patterns take the shared route constants
as literal text; with a `.` in moved prefixes, a lookalike path neither
reads a stored tile nor queues a fill or verify, and a path whose suffix
replaces the dots of `.json.gz` (`<cell>xjsonxgz`) does not read the stored
tile either.
