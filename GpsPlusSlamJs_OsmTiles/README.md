# GpsPlusSlamJs_OsmTiles

The `osm-tiles` Cloudflare Worker: OpenStreetMap city data as static files,
one per H3 resolution-7 cell. The store fills itself: the first time an app
asks for a cell it answers "not there" at once and fetches the cell in the
background; from then on it serves it to everyone from R2.

- `GET /osm/v3/<cell>.json.gz` - the cell's Overpass `out geom` JSON
  (gzip as the operator sent it, or uncompressed and compressed by the edge),
  open to every origin (`Access-Control-Allow-Origin: *`).
  When the cell is missing and an app asked (an allowed `Origin`), the answer
  is an uncached 404 and the store queues the fill itself, under a per-IP
  limit, a global daily cap and a backlog of 28; what does not fit comes with
  the next request. A serial queue consumer fetches the exact query the
  browser would have sent, from the public Overpass instances one after
  another, asking for gzip, and stores the bytes as sent. When they are all
  busy it tries again after about 10, 20 and 40 minutes, and every other
  fill waits ten minutes too.
- `POST /report/v3/<cell>?etag=` - a viewer found the stored tile bad (app
  origins only; per-IP limit; daily verify cap). The consumer checks the
  stored bytes itself and deletes only a bad tile; a report alone deletes
  nothing.

`v3` is the query schema version (`OVERPASS_SCHEMA_VERSION`); every path
follows it. The host and the paths have one home, the Osm package's
`source/osm-tiles-routes.ts`, which the Worker and the client both import.

The client side is the `StaticTileSource` of `GpsPlusSlamJs_Osm`, an opt-in
of `createCityTileSource`; for a missing cell, or on any error, it takes the
direct Overpass race at once.

Data (c) OpenStreetMap contributors, ODbL 1.0. The files are an unmodified
copy of the Overpass answer, and each one carries the licence notice in its
headers (`Link: <https://www.openstreetmap.org/copyright>; rel="license"`
and `X-Data-License`).

There is deliberately no list of stored cells. Fills follow viewers' GPS: an
app asks for the viewer's cell and its six neighbours, and all seven are
stored, so a group of stored cells can be the area around someone's home. A
public list with dates would show every such place in one request, while
without it finding an unknown place takes a probe per cell. Nothing is
stored about who asked for a cell. When it was fetched can be told: every
answer carries the date of its map data (`X-Osm-Base`, and the timestamp in
the body), which is close to it. The Worker's log (Workers Logs, kept for at
most 7 days) holds queue consumer lines naming cells, outcomes and times.
Request logging is off (`invocation_logs = false`). The HTTP handler stays
silent because the runtime attaches the request event, including the
visitor's IP address, to any line it writes. The private bucket object
`state/last-request-error` holds the latest request failure when storage
is available. A failed tile read returns an uncached 500 with open CORS.

## Files

- `src/osm-tiles-worker.ts` - the entry (routes + queue consumer).
- `src/routes.ts` - the HTTP surface and the bounds on what a GET may queue.
- `src/fill-tile.ts` - one fill; `src/verify-tile.ts` - one verify of a
  reported tile; `src/fill-state.ts` - daily caps, failure backoff, the busy
  hold, pending markers, verified memos; `src/overpass-body-check.ts` - completeness
  without parsing; `src/body-window.ts` - bounded head and tail reads of a
  (gzip) body; `src/tile-cell.ts` - cell validation and keys;
  `src/bindings.ts` - binding shapes.
- `../GpsPlusSlamJs_OsmDemo/scripts/prefill-cells.mjs` - lists which cells of
  our example places are stored and, with `--fill`, asks for the missing ones
  one a minute.

## What it costs

Cloudflare's Free plan allows 100,000 Worker requests and 10,000 queue
operations a day. One cold visit is 7 requests (one per cell; nothing is
asked twice), 7 queue messages of 3 operations each and, when the operators
answer at the first try, 7 upstream requests; a later visit is at most 7
requests and no more. The bound that bites first is `DAILY_UPSTREAM_CAP`
(300 requests to the donated Overpass servers a day): about 40 new places a
day at best, fewer when operators are busy. A busy answer (429 or a 5xx)
skips that operator's other hosts, and after a fill that met only busy
servers no fill runs for ten minutes, so a bad hour costs the servers one
cell's few requests every ten minutes, not one set per waiting cell. The
waiting messages go back to the queue without a request; with a full backlog
waiting all day that could take most of the queue's allowance, otherwise a
day's budget uses a small part of it.

## Develop, test, deploy

```bash
pnpm test           # format + build the OSM package + typecheck + unit
pnpm run test:unit
pnpm run deploy     # wrangler deploy of THIS Worker only
# which example cells are stored (reads only), and ask for the missing ones
pnpm --dir ../GpsPlusSlamJs_OsmDemo run prefill
pnpm --dir ../GpsPlusSlamJs_OsmDemo run prefill --fill
```

`wrangler.toml` here is the Worker's whole configuration: the R2 bucket
`osm-tiles`, the queue `osm-tiles-fill` (producer and serial consumer), the
per-IP rate limiter and the vars (`DAILY_UPSTREAM_CAP`,
`DAILY_REPLACE_CAP`, `MAX_PENDING_FILLS`, `DAILY_VERIFY_CAP`,
`USER_AGENT`). The
site Worker and the root `wrangler.toml` are unrelated.

`.github/workflows/deploy-osm-tiles.yml` deploys this Worker on a push to
`main` that touches this package or the Overpass query, and on demand. It
needs the repository secret `CLOUDFLARE_API_TOKEN` (the "Edit Cloudflare
Workers" token template, scoped to the account in `wrangler.toml`); without
it the job skips. Until then deploys are manual (`pnpm run deploy`).

**Deploy order: the client first, then the Worker**, for a change to what
a stored file may hold. (A change to how a fill is asked for is safe in
either order: a client that meets a 404 takes the race.) The Worker stores an
operator's gzip answer on its inflated head alone, so a partial answer
(Overpass's top-level `remark` after a timeout) can be stored, and only the
reader catches it: `StaticTileSource` and `OverpassSource` in the Osm
package refuse a `remark`. Every app that points at the host must run a
client with that check before this Worker serves gzip-stored tiles;
otherwise an older client takes a partial tile as the whole tile and keeps
it in its cache. A merge that changes both deploys them from the same push,
in no fixed order, so after such a merge deploy the Worker by hand (the
workflow's manual run) once the site's deploy has finished. Once the
workflow's secret exists, every such push deploys the Worker and the site
in no fixed order, a window of minutes in which the new Worker can serve
before the new client is live. And a deployed site does not reach a tab
already open: an old client keeps running there until it is reloaded. A
change that needs the new client first must therefore stay off the
Worker's storage path until the clients that lack it are gone, not merely
until the site is deployed.

The Worker is served on `osm-tiles.<account>.workers.dev`. A custom domain
is a configuration change: a `routes` entry here and the client's base URL
(`OSM_TILES_BASE_URL` in the Osm package's `source/osm-tiles-routes.ts`). It goes
on the Worker only, never on the R2 bucket. The main reason: a bucket
domain serves every object in it, and the bucket also holds the Worker's
own `state/` objects (fill failures, the daily counters, the busy hold, the
verify memos and the markers), which would become public. It would also serve
the files without the Worker's licence headers, CORS and data age.
