# GpsPlusSlamJs_OsmTiles

The `osm-tiles` Cloudflare Worker: OpenStreetMap city data as static files,
one per H3 resolution-7 cell. The store fills itself: the first time an app
asks for a cell it answers "not there" at once and fetches the cell in the
background; from then on it serves it to everyone from R2.

The client side is the `StaticTileSource` of `GpsPlusSlamJs_Osm`, an opt-in
of `createCityTileSource`; for a missing cell, or on any error, it takes the
direct Overpass race at once.

## The two requests

`v3` in both paths is the query schema version (`OVERPASS_SCHEMA_VERSION`);
every path follows it. The host and the paths have one home, the Osm package's
`source/osm-tiles-routes.ts`, which the Worker and the client both import.

**`GET /osm/v3/<cell>.json.gz`** answers with the cell's Overpass `out geom`
JSON (gzip as the operator sent it, uncompressed and compressed by the edge, or
its brotli twin, below), open to every origin (`Access-Control-Allow-Origin: *`).

- When the cell is missing and an app asked (its `Origin` is `https://<name>.csutil.com`,
  a branch preview or localhost), the answer is
  an uncached 404 and the store queues the fill itself, under a per-IP limit, a
  global daily cap and a backlog of 28; what does not fit comes with the next
  request.
- A serial queue consumer fetches the exact query the browser would have sent,
  from the public Overpass instances one after another, asking for gzip, and
  stores the bytes as sent.
- If a server is busy and none returns an invalid tile, a missing cell with no
  prior fault gets retries after about 10, 20 and 40 minutes, even if another
  server refuses the query.
- A failed tile read returns an uncached 500 with open CORS immediately.
  Background work has a 25-second deadline to avoid a runtime cancellation
  warning.

**`POST /report/v3/<cell>?etag=`** says that a viewer found the stored tile bad
(app origins only; per-IP limit; daily verify cap). The consumer checks the
stored bytes itself and deletes only a bad tile; a report alone deletes nothing.

## Licence of the data

Data (c) OpenStreetMap contributors, ODbL 1.0. The files are an unmodified copy
of an Overpass server's answer, and each one carries the licence notice in its
headers (`Link: <https://www.openstreetmap.org/copyright>; rel="license"` and
`X-Data-License`).

## Privacy: no list of stored cells

There is deliberately no list of stored cells. Fills follow viewers' GPS: an app
asks for the viewer's cell and its six neighbours, and all seven are stored, so
a group of stored cells can be the area around someone's home. A public list
with dates would show every such place in one request, while without it finding
an unknown place takes a probe per cell.

- **Nothing is stored about who asked for a cell.**
- **When it was fetched can be told:** every answer carries the date of its map
  data (`X-Osm-Base`, and the timestamp in the body), which is close to it.
- **The Worker's log** (Workers Logs, kept for at most 7 days) holds queue
  consumer lines naming cells, outcomes and times. Request logging is off
  (`invocation_logs = false`), and the HTTP handler stays silent, because the
  runtime attaches the request event, including the visitor's IP address, to any
  line it writes.
- **The last request failure** is kept in the private bucket object
  `state/last-request-error` when storage is available (last successful write
  wins).

## What it costs

Cloudflare's Free plan allows 100,000 Worker requests and 10,000 queue
operations a day.

- **One cold visit** is 7 requests (one per cell; nothing is asked twice), 7
  queue messages of 3 operations each and, when the operators answer at the first
  try, 7 upstream requests. A later visit is at most 7 requests and no more.
- **The bound that bites first** is `DAILY_UPSTREAM_CAP` (300 requests to the
  donated Overpass servers a day): about 40 new places a day at best, fewer when
  operators are busy.

### When the Overpass servers are busy

- A 401, 403, 408, 429, 451, 5xx or HTML or XML error page skips that operator's
  other hosts.
- **The hold:** a 408, 429, 5xx, error page or transport failure starts a
  ten-minute hold if every other answer was also busy or a standing refusal (401,
  403, 404, 406, 410 or 451). Any other 4xx prevents it. During a hold, waiting
  messages go back to the queue without an upstream request.
- **What a hold costs:** if each round takes three requests and meets only busy
  servers, each starts a hold, so the daily cap of 300 requests allows about 100
  holds. With 28 messages waiting at 3 operations each, that costs about
  100 x 28 x 3 = 8,400 of the 10,000 free queue operations a day. Recalculate
  this before raising either `DAILY_UPSTREAM_CAP` or `MAX_PENDING_FILLS`.
- **Without a hold**, if one server answers 400 to every cell while the others are
  busy, each cell can cost four rounds in about 70 minutes, each of at least three
  requests (up to five when overpass-api.de is the one that refuses), so 15 to 25
  such cells use up the daily cap.

## Build a region in advance

A viewer who opens a place first waits for a public Overpass server. For a
whole country the tiles can be built beforehand on one computer, without a
request to those servers: a temporary local Overpass server holds the
country's extract (for example from Geofabrik), and the Worker's own fill
code asks it for every cell whose bounding box lies inside the extract.

```bash
pnpm run build:osm       # the scripts import the OSM package's build
bash scripts/region-overpass.sh import <folder> <file.osm.pbf>
bash scripts/region-overpass.sh start
pnpm run region:build --poly <file.poly> --out <tiles folder>
pnpm run region:compare --tiles <tiles folder> --cells <cell,cell>
pnpm run region:upload --tiles <tiles folder>               # dry run
pnpm run region:upload --tiles <tiles folder> --limit 5 --go
bash scripts/region-overpass.sh remove                      # and its database
```

- Measured for Switzerland with 4 CPUs (7874 cells): import 51 minutes,
  build 2.3 hours, 2.1 GB of tiles.
- Disk: 54 GB for Switzerland while the build runs, nearly all of it tables
  addressed by OpenStreetMap's ids. They hardly grow for a larger country.
  See `scripts/region-overpass.sh.md` for a smaller form.
- `start` returns once the server answers. After a restart of the computer run
  it again: the database is kept.
- Build and upload can be stopped and started again at any time. A raised
  `OVERPASS_SCHEMA_VERSION` needs a new folder: the old one counts its cells
  as built, under the old keys.
- A cell that comes back without elements is not kept and fails the build:
  the server may hold another region. `--allow-empty` keeps such cells.
- **After a wrong database use a new folder.** Cells it covers in part look
  whole and are kept, and a build with the right one skips them. An upload
  therefore refuses a folder in which any build got a cell without elements,
  and one built before this was recorded, unless you confirm with
  `--every-build-had-the-right-database` (for example for a region with open
  sea).
- A cell on the region's border is skipped and filled on demand as before.
- An upload never replaces an object whose data is as new or newer.
- **A dry run costs one Worker request per tile:** it sends a `HEAD` for each
  through the live Worker, which counts against the 100,000 requests a day of
  the Free plan ([Workers limits](https://developers.cloudflare.com/workers/platform/limits/)).
  Once they are used up, this host refuses until midnight UTC, and every
  viewer asks the public Overpass servers instead: slower for them, and load on
  servers that others pay for.
  - Switzerland: 7874 tiles x 1 request = 7874, 8 % of a day.
  - Germany, estimated: 357,600 km2 / 4.66 km2 per cell x 0.95 (the share of
    cells not on the border, as in Switzerland) = about 73,000 tiles, so 73 %
    of a day. **Two dry runs in one day are 146,000 requests and use the day
    up.** With cells of 4.3 to 5.0 km2, the range over that country, it is
    136,000 to 158,000. A region of more than 100,000 tiles does it in one run.
  - `--limit <n>` ends a dry run once `n` tiles would be put: on a region of
    which little is stored, that is about `n` requests.
  - With `--go` the look goes to the bucket itself, not through this Worker.
- A client keeps a tile it holds already; new tiles reach new clients, and
  all of them only with a raised `OVERPASS_SCHEMA_VERSION`.
- Cells built this way say nothing about where a viewer was, but the privacy
  rule above stays: no list of what is stored.

## Brotli twins: tiles at less than half the size

A stored tile is the operator's own fast gzip. `scripts/repack-tiles.ts` packs
the same content with brotli at its highest level and stores it as a second
object, the tile's twin, under `twins/`. The Worker serves the twin to clients
that read brotli; every other client gets the stored gzip file, unpacked by
the edge for one that names no encoding.

- **Sizes, gzip file to twin** (2026-12-25): Munich 3,717,677 to 1,684,497
  bytes, Cologne 4,016,722 to 1,820,745, New York 3,818,588 to 1,737,612. The 117
  cells of the example places: 329.2 to 141.0 MB, 57 % less.
- **Unpacking a twin costs no more than unpacking the gzip file** (Munich,
  Cologne and New York, 82 runs each on one desktop processor: 57 to 73 ms
  against 65 to 80 ms). In Chromium, from the request to the parsed JSON, the
  twin was 0.6 to 1.2 s faster at 16 Mbit/s, 0.07 to 0.4 s at 50 Mbit/s and level
  without a limit, with the page's thread slowed 1, 4 and 6 times. That slowing
  does not reach the browser's own unpacking, and no phone was measured: if one
  unpacked brotli 20 % slower than gzip at a sixth of this speed, the gain
  would end at about 200 Mbit/s.

```bash
cells=$(pnpm --silent --dir ../GpsPlusSlamJs_OsmDemo run prefill --print-cells)
pnpm run tiles:repack --cells "$cells"           # dry run, writes nothing
pnpm run tiles:repack --cells "$cells" --apply   # writes the twins only
```

- **The stored tile is never touched.** Fill, refresh, report and verify work on
  it alone. When it changes, its twin is out of use at once and the gzip file is
  served until the script has run again.
- **The way back is one switch:** `BROTLI_TWINS = "off"` in `wrangler.toml` and a
  deploy. The twins can stay in the bucket.
- **The order is free:** without twins the Worker serves the gzip files, and
  without the new Worker nobody reads the twins.
- The script takes a list of cells and never makes one of what is stored.

## Development

```bash
pnpm test           # format + build the OSM package + typecheck + unit
pnpm run test:unit
# which example cells are stored (reads only), and ask for the missing ones
pnpm --dir ../GpsPlusSlamJs_OsmDemo run prefill
pnpm --dir ../GpsPlusSlamJs_OsmDemo run prefill --fill    # one a minute
```

### Files

- `src/osm-tiles-worker.ts` - the entry (routes + queue consumer)
- `src/routes.ts` - the HTTP surface and the bounds on what a GET may queue
- `src/fill-tile.ts` - one fill
- `src/verify-tile.ts` - one verify of a reported tile
- `src/fill-state.ts` - daily caps, failure backoff, the busy hold, pending
  markers, verified memos
- `src/overpass-body-check.ts` - completeness without parsing
- `src/body-window.ts` - bounded head and tail reads of a (gzip) body
- `src/brotli-twin.ts` - the key of a brotli twin and when it is served
- `src/tile-cell.ts` - cell validation and keys
- `src/bindings.ts` - binding shapes
- `scripts/` - building a region in advance and making brotli twins; not part of
  the Worker
- `../GpsPlusSlamJs_OsmDemo/scripts/prefill-cells.mjs` - the `prefill` command
  above
- `wrangler.toml` - the Worker's whole configuration: the R2 bucket `osm-tiles`,
  the queue `osm-tiles-fill` (producer and serial consumer), the per-IP rate
  limiter and the vars (`DAILY_UPSTREAM_CAP`, `DAILY_REPLACE_CAP`,
  `MAX_PENDING_FILLS`, `DAILY_VERIFY_CAP`, `BROTLI_TWINS`, `USER_AGENT`). The site
  Worker and the root `wrangler.toml` are unrelated.

## Deployment

- **By hand:** `pnpm run deploy` (`wrangler deploy` of this Worker only).
- **By `.github/workflows/deploy-osm-tiles.yml`:** on demand, and on a push to
  `main` that touches this package, the Osm package's source or `package.json`, or
  the lockfile. It needs the repository secret `CLOUDFLARE_API_TOKEN` (the "Edit
  Cloudflare Workers" token template, scoped to the account in `wrangler.toml`);
  without it the job skips.

### Deploy order: the client first, then the Worker

This holds for a change to what a stored file may hold. A change to how a fill is
asked for is safe in either order: a client that meets a 404 takes the race.

- **Why:** the Worker stores an operator's gzip answer on its inflated head alone,
  so a partial answer (Overpass's top-level `remark` after a timeout) can be
  stored, and only the reader catches it: `StaticTileSource` and `OverpassSource`
  in the Osm package refuse a `remark`. Every app that points at the host must run
  a client with that check before this Worker serves gzip-stored tiles; otherwise
  an older client takes a partial tile as the whole tile and keeps it in its cache.
- **One merge that changes both does not keep the order.** With the workflow's
  secret set, the push deploys the Worker and the site in no fixed order, a window
  of minutes in which the new Worker can serve before the new client is live.
  Without it, deploy the Worker by hand once the site's deploy has finished.
- **A deployed site does not reach a tab already open:** an old client keeps
  running there until it is reloaded. A change that needs the new client first must
  therefore stay off the Worker's storage path until the clients that lack it are
  gone, not merely until the site is deployed.

### The domain

The Worker is served on `osm-tiles.<account>.workers.dev`. A custom domain is a
configuration change: a `routes` entry here and the client's base URL
(`OSM_TILES_BASE_URL` in the Osm package's `source/osm-tiles-routes.ts`).

It goes on the Worker only, never on the R2 bucket. A bucket domain serves every
object in it, and the bucket also holds the Worker's own `state/` objects (fill
failures, the daily counters, the busy hold, the verify memos, the markers and
`state/last-request-error`), which would become public. It would also serve the
files without the Worker's licence headers, CORS and data age.
