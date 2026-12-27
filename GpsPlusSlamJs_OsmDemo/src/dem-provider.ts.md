# `dem-provider.ts`

## Purpose

The demo's DEM composition, as one testable factory: **Mapterhorn primary, AWS
Terrarium fallback, both behind a single `createCachingTileFetch`** wired to
the same blob store the OSM tiles persist through.

## Public API

- `createDemProvider({ store, decodePng, fetchImpl?, primaryTimeoutMs?,
fallbackTimeoutMs?, publishTimeoutMs?, onUpgrade? }): RacingElevationProvider` —
  the seam plus `racingProvider`'s `stats` surface. **The composition changed
  on 2026-08-19** from `fallbackProvider` to a race; see the section at the
  bottom for why, and `racing-provider.ts.md` for the seam itself.
  - `store` — an `OsmBlobStore`; the worker passes the **same** OPFS-backed
    store the OSM tiles and the rule table use. DEM entries are keyed by full
    request URL, so the three key families (`https://…`, `osm/v{n}/…`,
    `rules/v1/…`) coexist without a second store.
  - `decodePng` — `browserPngDecoder()` in the worker (it decodes WebP too —
    `createImageBitmap` sniffs bytes, the "Png" is historical); a synthetic
    decoder in tests, so no image codec runs in Node.
  - `fetchImpl` — the network, defaulting to global `fetch`. Injected so tests
    can count and script requests per host.
  - `primaryTimeoutMs` / `fallbackTimeoutMs` — per-tile deadlines, defaulting to
    `PRIMARY_DEM_TIMEOUT_MS` (**45 s**) and `FALLBACK_DEM_TIMEOUT_MS` (8 s).
  - `publishTimeoutMs` — the bound on the whole composition, default
    `PUBLISH_DEADLINE_MS` (12 s). **This is the one that keeps the terrain gate
    from firing**, not the per-source deadlines.
  - `onUpgrade` — where Mapterhorn's late heights are delivered. Late binding is
    expected; the worker assigns it after building the terrain field.
- `createOuterDemProvider({ store, decodePng, fetchImpl?, zoom? })`: the source of the
  ground beyond the near square ([`worker/outer-heights.ts`](./worker/outer-heights.ts.md)).
  Mapterhorn alone, at zoom `OUTER_DEM_ZOOM` (11), through the same store: the
  AWS tiles have broken pixels at that zoom, and a failed tile must show as a
  gap, not be filled from elsewhere. `zoom` may be
  `OUTER_DEM_ZOOM_BESIDE_GLOBE` (12), used beside the globe: the ground's edge
  then stays nearer to the globe's terrain beside it, for more tiles. Or `RIM_DEM_ZOOM` (14),
  the finest zoom of the globe's relief, read along the ground's rim only
  ([`worker/rim-blend.ts`](./worker/rim-blend.ts.md)); a test holds it equal
  to the relief's own. It keeps 32 decoded tiles, the whole rim up to 50
  degrees of latitude.
- `createRimDemProvider({ store, decodePng, fetchImpl?, besideGlobe })`: that
  provider at `RIM_DEM_ZOOM` beside the globe, and none without it, so away
  from the globe nothing of the rim is read. It asks with low priority, as the
  globe's land comes from the same server and would wait behind it. The worker's choice lives here so
  a test holds it.
- `PRIMARY_DEM_TIMEOUT_MS`, `FALLBACK_DEM_TIMEOUT_MS`, `PUBLISH_DEADLINE_MS` —
  exported so a test can assert the relationships between them and the terrain
  gate rather than restate the numbers.
- `PREFERRED_DEM_SOURCE_ID` (`"mapterhorn"`) / `FAST_DEM_SOURCE_ID`
  (`"aws-open-data"`) — what `stats.servedBy` reports. Named explicitly because
  both ends are `TerrariumProvider` instances differing only by URL.
- `DEM_URL_TEMPLATES` (`preferred`: Mapterhorn, `fast`: AWS) - the two arms'
  tile URLs, used by `createDemProvider` itself and by `city-data-plan.test.ts`,
  which holds the Osm library's `cityDataPlan` with these templates to what
  this provider actually requests (the globe's former arrival prefetch warmed
  them before city data loading moved into the library).

- `PREFERRED_DEM_ZOOM` (12): the zoom Mapterhorn is read at for the near ground;
  AWS stays at 13. See "Mapterhorn at zoom 12".
- `DEM_SOURCE_ID` — `"mapterhorn+terrarium"`, the composed provider's
  `sourceId`. The worker reports it with every terrain result
  (`TerrainResult.demSourceId`) and the AR readout renders it on the terrain
  line.
- `DEM_ATTRIBUTION_ENTRIES` — the credits `main.ts` hands the map's attribution
  line while terrain is on screen. Names **both** sources unconditionally,
  because the fallback can serve any tile the primary lacks.
  - **Two entries, not one composed string.** Each is its own row of the
    footer line's Credits view, its `full` sentence a link (`href`) to the
    page that lists that provider's sources and licences, so the two sources
    have to stay apart all the way to the DOM. Neither is `pinned` into the
    resting line: their licences accept a credit one tap away (the reasoning
    and sources are in [`attribution-view.ts.md`](./attribution-view.ts.md)).
    The composed `DEM_ATTRIBUTION` constant that used to live here is gone —
    nothing rendered it once the line took entries, and an exported string
    with only a test for a reader is a dead export.

## Mapterhorn at zoom 12

Mapterhorn has zooms above 12 only under national models. At 13 it answered 404
over whole countries (Iceland, Kenya, Brazil, Hong Kong among them), so the AWS
tiles were the only near ground there, and their broken pixels were drawn:
over Reykjavik -1224 to 913 m where the land is -4 to 58 m, as spikes between
the houses. They are broad blobs, so no small filter takes them out.

- **Zoom 12 is there everywhere on land,** and its 512 px tiles have the pixels
  of a 256 px tile at 13, the lattice the terrain field samples. Where both
  exist, a pixel at 12 is the mean of the four at 13 within 0.25 m (eight
  cities).
- **AWS still comes first where it answers first,** so its spikes can stand
  until Mapterhorn's answer replaces them, and stay while Mapterhorn is down.

## Why the deadlines exist, and what each one bounds

**The failure they were introduced for.** `fallbackProvider` asked the fallback only for
positions the primary returned `undefined` for. A primary that is **slow**
rather than broken produces no such positions — so the fallback was not
consulted at all, and a working source sat idle behind a stalled one. Measured
that day: the four z13 tiles one terrain window needs took **21.7 s** from
Mapterhorn and **1.04 s** from AWS, past the consumer's 15 s terrain gate, with
`cf-cache-status: HIT` on the slow responses. The owner reported it as "the
fallback is broken"; the fallback was fine and unreachable.

**The race replaced that composition, and the deadlines' jobs changed with it.**
Three numbers now, each bounding something different:

- **`FALLBACK_DEM_TIMEOUT_MS` (8 s)** — one AWS tile request. A last resort
  against a hang on the source the user actually waits for.
- **`PRIMARY_DEM_TIMEOUT_MS` (45 s)** — one Mapterhorn tile request, about
  twice the measured worst tile (21.7 s). An answer cut off here is lost. **Nobody
  waits for this**, so it is a pure anti-hang guard on a request whose only job
  is to arrive eventually as an upgrade. It has to be long for the same
  reason: with a limit of 3 s the race could never be won, since every measured
  Mapterhorn tile exceeds that.
- **`PUBLISH_DEADLINE_MS` (12 s)** — the whole composition, and **the only one
  that keeps the terrain gate from firing**.

**Why the third exists.** The per-source deadlines do not bound the
composition. `racingProvider` waits for a usable answer from EITHER arm and
gives up only when BOTH are spent, so a fast source that answers "no coverage"
at 8 s leaves the batch waiting on the preferred arm until its 45 s. The 15 s
gate would fire before that, the mesh be built flat, and there would be no
elevation.

Expiring the publish deadline publishes an absence and **keeps the upgrade**, so
a merely-slow preferred source is not discarded, only deferred.

**The trap, if this is ever reimplemented:** a per-request deadline must surface
as a `TimeoutError`, not an `AbortError`. `TerrariumProvider.load` rethrows
aborts and degrades everything else, so an `AbortController`-based deadline
would reject the whole batch while looking like a fix. See `terrarium.ts.md`.

## The partly-answered window

**A window where some positions came back `undefined` is filled with the MEAN of
the ones that answered.** That was permanent until 2026-08-19: mean-filled posts
were written with the same `posts.set` as measured ones and then skipped by
`ensureAround`'s write-once guard forever, so a tile that failed while its
neighbours succeeded left thousands of posts holding a plausible, wrong height
for the life of the page.

**Two things replace such a mean.** Mapterhorn's late answer, when only AWS
lacked the tile: `replacePosts` puts it in at once. When **both** sources fail
for a tile there is no late answer; `terrain-field.ts` tracks invented posts and
asks for them again on a later pass, which the page starts by itself after 30,
60 and 120 s ([`terrain-cycle.ts`](./terrain-cycle.ts.md)).

## Invariants & assumptions

- **Precedence, not consensus.** Mapterhorn is strictly better wherever it has
  data (national LiDAR, Copernicus GLO-30 elsewhere), so the primary's answers
  survive untouched and the fallback fills only `undefined` gaps —
  `fallbackProvider`'s own header carries the two-source-median argument
  against blending.
- **One caching fetch for both providers.** Cache keys are full URLs, so the
  sources cannot collide; a cached tile survives a reload through the injected
  store (the offline-cold-start behaviour `caching-tile-fetch.ts` exists for).
- **Each source keeps 20 decoded tiles** (`NEAR_TILES_KEPT`), about 25 MB for
  both. That is the largest terrain window at 65 degrees of latitude (16 tiles)
  and the row of four that a walk adds. A smaller limit would decode tiles of
  the ground underfoot again for every new window; the library's default of 64
  is 80 MB for both.
- **Pure wiring.** No browser API is touched here; everything browser-bound
  (`navigator.storage`, `OffscreenCanvas`) stays in `demo-worker.ts`, which is
  exactly why this module can be unit-tested and the worker's `init` cannot.
- **Failure degrades per position.** A 404/outage on either host becomes
  `undefined` per post inside `TerrariumProvider`; a fallback failure never
  destroys the primary's answers (library-tested).

## Known gaps / follow-ups

- **`TerrariumProvider` still hardcodes the AWS attribution** whatever
  `urlTemplate` it is given, so the composed provider's own `attribution` field
  reads as the AWS credit twice and the demo displays its own
  constants instead. **The `sourceId` half of this was fixed on 2026-08-19** —
  `TerrariumProviderOptions` now accepts one, which the race needed so
  `stats.servedBy` could tell the two instances apart. The attribution half
  remains: accept `attribution?` too, then derive `DEM_ATTRIBUTION_ENTRIES`
  from the composed provider rather than from constants. Note the follow-up got
  slightly harder in round three and slightly more worthwhile: the demo now
  needs a SHORT name per source as well as the full credit, which a library
  `attribution` string would not supply — so the honest library shape is a
  credit object rather than a string.
- **Per-sample source attribution is deliberately absent.** The
  `ElevationProvider` seam returns heights with no per-position provenance, so
  "which member answered THIS post" is unknowable here; what IS known is the
  aggregate — `stats` counts positions per source, and the HUD renders the
  primary's share beside the composed id. True per-sample provenance would be
  a library seam change — file it as such rather than approximating it in the
  demo.
- **A DEM source change means a mesh rebuild, never a live re-sample.** The
  building bases are baked into vertices against the field the worker held at
  mesh-build time, so any future runtime source switch (a settings toggle, a
  self-hosted mirror) must ride the existing terrain-gate/rebuild path —
  load the new field, bump the terrain stamp, rebuild — exactly as a position
  change does. Re-sampling the live field under standing geometry would leave
  the buildings on the old source's ground while every readout describes the
  new one: the divergence class `worker/terrain-gate.ts` exists to prevent.

## Examples

```ts
const provider = createDemProvider({
  store, // the worker's OPFS blob store
  decodePng: browserPngDecoder(),
});
const terrainField = createTerrainField({ provider });
```

## Tests

`dem-provider.test.ts` — primary-first (no AWS request while Mapterhorn
answers), fallback on a primary 404, Mapterhorn's heights where it has no zoom
above 12, a repeat query served from the injected
store with **zero** network fetches (a second provider instance models a
reload), the serving stats (primary-served against fell-back), and the
`DEM_SOURCE_ID`/`DEM_ATTRIBUTION_ENTRIES` identities, and the rim provider:
none without the globe, zoom-14 tiles beside it. The kept tiles: the largest
window at 0, 47 and 65 degrees (9, 9 and 16 AWS tiles, and Mapterhorn's at its own
zoom, counted from the real tile arithmetic) is not decoded twice, nor after one step on, and tiles left behind
are let go.

Two cases carry the deadline and are the ones to keep if anything here is ever
trimmed:

- _"lets the fallback serve when the primary is SLOW rather than failing"_ — the
  assertion whose absence let the 2026-08-19 regression ship. It has to live at
  THIS seam: against `fallbackProvider` directly a never-settling fake primary
  hangs forever, because that combinator carries no deadline of its own.
- _"degrades on a DEADLINE but still propagates a caller's ABORT"_ — the two
  halves together, because it is the difference between them that matters.

No
property-based spec, deliberately: every behaviour is a composition of
already-property-tested library parts (`fallbackProvider`,
`TerrariumProvider`, `createCachingTileFetch`), and a property over the wiring
would re-test those parts through one fixed configuration.

The e2e side: `playwright-tests/fixtures.js` intercepts **both** DEM hosts
with the same synthetic tile (the provider's tile-size invariance is
library-tested, so a 2×2 PNG exercises the real path), and
`boot-and-shell.spec.js` asserts the attribution credits both sources.

## The DEM race (2026-08-19) — what replaced the fallback

`createDemProvider` now returns a **`racingProvider`**, not a
`fallbackProvider`. Both sources are asked at once, whichever answers first is
published, and Mapterhorn's heights replace AWS's in place when they land.

**Why the composition changed.** `fallbackProvider` consults the fallback only
for positions the primary returned `undefined` for. A merely SLOW primary
therefore leaves no gap, so the fallback was unreachable rather than broken —
which is what the twelfth testing session saw as "15 s of waiting and then no
elevation at all".

**Why the primary's deadline is the long one.** Mapterhorn measured 3.0–21.7 s
per tile on one connection, so a short limit would mean that its LiDAR heights
are never served there. Under the race nothing waits for the primary, so its
deadline is no latency control but a pure anti-hang guard: **45 s**, twice the
measured worst case. That something is published before the terrain gate's 15 s
is the publish deadline's job (12 s), not a source's.

- Keeping the primary at 3 s would ship a race that can never be won.
- `dem-provider.test.ts` asserts the new relationships, and its comment records
  the old ones so the inversion is not mistaken for drift.

**The two ends are named.** Both are `TerrariumProvider` instances differing
only by `urlTemplate`, and both reported `sourceId: "terrarium"` until this
change — which made `stats.servedBy` unable to say which DEM the field came
from, the one thing it exists for. `PREFERRED_DEM_SOURCE_ID` and
`FAST_DEM_SOURCE_ID` fix that. `DEM_SOURCE_ID` still names the composition.

**Stats are a different shape now**, deliberately. See
`racing-provider.ts.md` — the old primary-vs-fallback ratio becomes
arithmetically undefined when both sources answer every position.

### The count of made-up heights

`TerrainResult.meanFilledPosts` carries how many posts of the window hold such
a mean. The worker reads it to say that heights are missing
(`TerrainResult.heightsMissing`); no readout shows it, so that the page carries
less diagnostic text.
