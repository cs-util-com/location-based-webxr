# `src/demo-pipeline.ts`

## Purpose

Fetch → `AffordanceIndex` → scored cells and regions. The demo's whole data
path, with no DOM in it.

## Public API

- `class DemoPipeline` — `update(position, category, signal?): Promise<DemoSnapshot>` (the signal is checked PER TILE, which is where the saving is: a tile is ~21 MB), `scoreFor(cell): CellScore | undefined` (so `explainCell` can be answered inside the worker, where the merged features already are),
  `features()`, `loadedTiles()` and `tileResult(tile)` (a held cell's data as it
  was fetched, for the city's cell-by-cell build), static `chunkFor(position)`
  - `geoEvent(position, category, now, signal?, options?)` →
    `{ event, stats, missingTile }`. `options.overlapMinutes` is the C#'s handover window;
    omit it for the production default and pass `0` for an explicitly picked
    time, which is a request for THAT slot rather than a statement about
    arriving (see `nextEventTime`).
  - **`stats` is `GeoEventStats` (W7), and it is only measurable here**: the
    counters live on the index and the phase timings on this method, both
    private inside the worker.
    - **The pinning numbers are taken per search, not read off the index.**
      `chunksPinnedPeak` counts the chunks this search read, by pinning them all
      at its end; the index's own peak is a session maximum that never resets.
      `pinnedOverCap` is that count against `index.maxRetainedChunks`, because the
      index's field is set only by `evictBeyond`, which never runs during that count.
      `climbsStarted` counts the last pass only: the search runs again after each
      download, and counting those would report one climb several times.
  - **A neighbouring event tile is searched batch by batch, on ground that is
    loaded already.** Only the reach of the batches that are tried counts: a tile
    whose first ten places give a quest needs no map for the next ten. It is left
    out when a batch reaches missing map. Asking only for the centre of the tile
    broke the promise that a neighbour whose data is missing is skipped, because
    loading one costs 15 to 90 s. The ground a neighbour's climbs can reach extends
    `CLIMB_STEPS + 1` cells past each of its candidates, and its candidates are
    seeded across its whole bounding box: ~550 m past the centre, into fetch
    tiles nothing had checked. Measured at the demo's Manhattan default as six
    of seven neighbours admitted and three tiles downloaded;
    `geo-event-reach.test.ts` has the geometry and
    `demo-pipeline.test.ts` the end-to-end rule.
    - **And it is admitted AFTER the centre's own download** (DEC-T13,
      2026-09-05). The gate used to run before step 2; the centre's reach
      overhangs into fetch tiles the refresh never loaded, that download often
      completes a neighbour's reach, so the first press searched the centre
      alone and the second press, from the same spot, searched four tiles —
      the "press again and a second quest appears" the owner reported as
      non-determinism. Now both presses see the same tiles, at no extra
      download.
    - **It holds for each batch.** A neighbour whose first ten places give
      nothing, and whose next ten reach missing map, is left out as well. So what
      is shown there is the quest its own players see, or none.
      `demo-pipeline.test.ts` "does not creep outward" runs at Manhattan,
      where the first press downloads, for exactly this.
  - **One pick per spot.** `newGeoEventFor` is given `isSameQuestSpot`
    (`MIN_PICK_SEPARATION_STEPS`, `resolutions.ts`): two tiles that climbed
    onto one plateau from two sides — candidates are seeded in overlapping
    bounding boxes — report it once, the higher heat surviving, an exact tie
    going to the smaller cell id. `demo-pipeline.test.ts` rebuilds the owner's
    report from the seed: the closest cross-tile candidate pair at Cologne, a
    hot patch at their midpoint, both climbs on its plateau, one pick.
  - **Up to ten batches of ten places, each on ground that is all known.** The
    ground a batch can reach is scored before its first climb, and its missing map
    tiles are fetched for the user's own tile. The next batch is prepared only when
    this one gave no place. So the quest follows from the tile, the time and the
    map, never from where the player stands or what this device has scored, but for
    one case:
    - **Known limit: the heat depends on which map tiles are held.** An area that
      surrounds the box of a map tile completely is named only for a tile farther
      out. A device that holds only the inner tile rates all of its ground without
      the area, not only the rim, and can have another quest than one that holds
      both. `settledRatings` would close this for more downloads
      ([what it costs and how often it happens](../docs/2026-12-31-1751-quest-heat-by-held-tiles-followup.md)).
    - **A tile that does not load ends the search** without a quest for the tile.
      `missingTile` names it, so that the caller can report a failed download
      instead of "no quest"; it is `undefined` when all needed map was there.
      The rest of the batch, or the next one, would give another quest than the
      device beside it has.
    - **Bound:** a tile that did not load is asked for again only when another tile
      came while the search ran. All batches of an event tile reach into
      3 map tiles at most (checked on 39,000 event tiles). Only houses that the
      best places wait for can add to them.
  - **In pieces of about 100 ms.** A search takes up to 70 batches (ten in each of
    seven tiles). `rest` is awaited between two of them once a piece is full
    (`worker/in-pieces.ts`), so that the worker can answer other messages, and a
    search whose signal is aborted stops there.
    - Measured in Node on two captured places, all map tiles held: the longest
      stretch lasts between 0.15 and 0.23 s, and on one of them with a quarter of a
      processor core between 0.8 and 0.9 s.
    - **One batch is not cut.** It is what the longest stretch consists of, and it
      grows with the features of the map.
    - **When a map tile comes in a rest or during a download, the search runs
      again** on the new map: the batches before it were judged by other ratings,
      and the new map can need a further tile. This ends, because every further
      round needs a tile that was not here before. Scores that the moving picture
      drops in a rest are made again when they are read.
    - **Each search names its missing tiles anew.** What a neighbour waited for is
      never fetched for the user's own tile.
  - **Never in a house.** The search asks `searchHousesOf`
    (`geo-event-houses.ts`). The best place of the centre tile can wait for the
    next map tile, whose houses reach over the rim. That tile is fetched like one
    whose ground is missing, and only then the neighbours are admitted.
    - **The centre tile stays exempt**: the user is standing in it, so it is
      searched whatever it costs. Its own reach can overhang what a refresh
      loaded (one tile at Manhattan), which is a separate open question.
    - **DEC-R9-4 is untouched.** Every tile's event is still a pure function of
      (tile, time); only WHICH tiles are visible changes, which is exactly what
      DEC-R9-15 already accepted — "a device that has loaded more discovers more
      of them, and they converge".
- `interface DemoPipelineOptions` — `source`, `table`, `categories?`,
  `monotonicNow?`, `maxChunks?`, `rest?`
  - `rest` resolves after the waiting messages have been handled. The worker gives
    a macrotask; left out, a search keeps the thread.
  - `maxChunks` is **forwarded** to `AffordanceIndexOptions.maxChunks`, which has
    always been public; this wrapper simply never passed it on. Omitted means the
    index's default of 488 (`CHUNKS_PER_WORKING_SET × WORKING_SETS_RETAINED`).
  - **The cap is what bounds stage 5.** 488 chunks × 49 res-13 children = 23 912
    cells is the hard ceiling on `scoresByCell`, and therefore on every derive
    pass, however far the user walks. `derive-growth.test.ts` measures the
    approach to it and asserts the plateau; its header carries the recorded 3 km
    table and the ~1.1 s-per-refresh derive cost at the cap.
- `interface DemoSnapshot` — `cells`, `regions`, `threshold`, `missingTiles`,
  `loadedTiles`, `stats`, `radius`
  - `radius` is which ring of the progressive widening this snapshot describes,
    normalised from `update`'s optional `radius` argument in ONE place so the
    snapshot cannot claim a ring the fetch loop never covered. Compare it against
    `SCORE_DISK_MAX_RADIUS` — or better, against `isFinalRing` in
    `refresh-cycle.ts`, which lives next to the list that defines "last" — to ask
    whether more snapshots are coming. See `refresh-cycle.ts.md`.
  - `loadedTiles` are the res-7 tiles currently held, surfaced so the map can
    DRAW the downloaded extent. "One res-7 tile" stays an abstraction until it
    is a box over a city — and the query covers the tile's bounding box, not the
    hexagon, which is a 1.39× difference worth seeing rather than being told.
    See `fetch-extent.ts.md`.

## Invariants & assumptions

- **`update` checks its `AbortSignal` TWICE, and both are load-bearing.** Once per
  tile in the fetch loop, and once again after the loop before scoring.
  - The per-tile check is where the bytes are: a tile is ~21 MB.
  - The post-loop check exists because the per-tile one only fires when there IS a
    next tile, and at an interior position the working set needs exactly one. A run
    superseded during its single fetch would otherwise go on to score 19 chunks and
    931 cells for a position the user had already left. **A test found this** — see
    `demo-pipeline.test.ts`.
  - **The signal IS threaded into `fetchTile`**, so a superseded run stops the
    transfer rather than merely stopping before the next one. This section used
    to say the opposite - that the API change through `OsmDataSource`,
    `CachingSource` and `OverpassSource` was "its own piece of work" and that
    the in-flight request completes. That change has since landed, the inline
    comment saying so was removed with it, and this copy outlived the
    constraint it described. Raised in review of PR #475.
  - **A ring's missing tiles are fetched ONE at a time** (`FETCH_CONCURRENCY`,
    1 since 2026-09-22). It was two, so that two tiles cost `max(t1, t2)`
    rather than `t1 + t2`.
    - **The two in-flight requests moved to RACING instead**, by owner
      decision: the source now asks two operators for each cold tile and takes
      the first answer. Ring parallelism helped the 18.8% of positions whose
      first ring needs two tiles; racing helps every cold tile, and helps on the
      axis that actually hurt - measured 4 of 9 tiles served inside the deadline
      without it against 7 of 9 with it.
    - The client's peak is therefore unchanged at two in-flight requests.
      Raising this back to two without lowering something else would make it
      four, and that number was sized against Overpass's per-operator
      `Rate limit: 2`.

- **DOM-free and unit-tested, because the browser is a bad debugger.** Iteration
  8's value is a human judging a picture; getting the data to the picture is
  ordinary wiring that fails in ordinary ways, and separating the two is what
  makes "is the data wrong or the drawing wrong?" answerable.
- **This is the first real consumer of `AffordanceIndex`** — which is why the
  lifecycle layer was built before this iteration rather than during it.
- **Fetch failures are COLLECTED, not thrown.** A demo that dies because one of
  three tiles was rate-limited hides the two that arrived, and "some of the map
  is missing" is precisely the state the fetch policy degrades into by design.
  `missingTiles` is surfaced so the UI can say so.
- **Tiles already handed to the index are not refetched** on a redraw.
- **Still no store and no event emitter INSIDE this class**, though the reason
  has narrowed. The original claim was that the demo needed no shared-state
  layer at all — right for two write-only views and one input. Round-1 feedback
  added a legend, a details panel and a selected cell three views must agree on,
  so a Redux store now exists in `osm-store.ts` — but it sits **above** this
  file. This class stays a pure data producer: position and category in, a
  `DemoSnapshot` out, no subscriptions and no dispatch. That is what keeps "is
  the data wrong or the drawing wrong?" answerable by testing it in isolation.

- **`chunkFor` computes the chunk the SAME way `update()` does** —
  `latLngToCell(…, SCORE_CHUNK_RES)`, never `toScoreChunk` of a res-13 cell.
  The two are different functions: `toScoreChunk` walks the H3 **index**
  hierarchy, and H3 children are not geometrically contained by their parents.
  Four of sixty positions on a Cologne sweep disagreed, so a label built the
  index way names a different chunk than the one that was scored — and making
  the chunk grid legible is this view's entire job.

## The cell array is optional (round 10, stage B)

`update`'s fifth argument takes `{ includeCells }`, defaulting to `true`.

**Why it exists.** The array structured-clones across the worker boundary in a
measured 27–35 ms at the 488-chunk cap, three times per move — and in the
**default configuration the page draws none of it**. The `cells` layer is off
(DEC-R7b-5/R7b-6, because the map would draw one Leaflet polygon per cell), the
regions are computed here, and the only other thing the page did with the array
was derive `heatScale`'s `max`. So ~24 000 cells travelled to produce one number.

The snapshot now reports `observedMax`, `aboveThresholdCount` and `cellCount`,
and the array is skipped when nothing draws it. All of those plus `regions` and
`threshold` are reported either way, so the visible surface is identical.

**Since DEC-H5 `observedMax` is no longer the ramp.** The ramp is fixed at
`HEAT_CAP`, so this is the highest score PRESENT — reported only so the legend
can still describe the data on screen, which a constant ramp otherwise removes.
`aboveThresholdCount` drives the legend's "nothing scores above the bar"
message; it used to be inferred from `max <= threshold`, which worked only
because the max was observed and would have died silently under a fixed ramp.

**All four derive reductions are one pass** (DEC-H6/H10). The `values()` spread,
`cellsAboveThreshold`, the `cells.map` that allocated a score array, and
`heatScale`'s own scan were four full-length walks over up to 23 912 cells,
three times per move. They are independent reductions over the same sequence, so
they fuse into the single loop in `update`. Derive was measured at ~1.1 s per
refresh at the chunk cap before this — see `derive-growth.test.ts`.

**This withholds nothing from anything that needs cells.** Cell-level algorithms
run _here_, against the index: the geo-event's hill climb makes thousands of
`cellState` reads as synchronous callbacks that cannot cross a structured clone,
so it returns a finished event rather than the field it walked. NPC navigation is
designed the same way — its plan notes that `connectedComponents` produces
"coloured slabs for display, not a traversal graph". The rule both follow is
**compute where the data lives, send the answer**, and `includeCells` is a flag
rather than a deletion because the cells layer still needs the array when it is
switched on.

## Examples

```ts
const pipeline = new DemoPipeline({ source, table });
const snapshot = await pipeline.update({ lat: 50.94, lng: 6.96 }, "walkable");

// The default configuration: regions, threshold, observedMax,
// aboveThresholdCount and cellCount, but no ~24 000-cell array to clone.
const lean = await pipeline.update(at, "walkable", undefined, undefined, {
  includeCells: false,
});
```

## Tests

`geo-event-houses.test.ts` covers the houses: an event moves out of a house that
is built on its place, and the map tiles that such a house reaches into are
fetched before the search answers. Two players in a tile get the same quest
where the first ten places give none, wherever they stand and have been. A tile
that does not load ends the search, in the first batch and in the second. A
neighbour tile shows the quest its own players see, or none. A search rests
between two batches, stops there when it is ended, and finds the same quest when a
map tile comes meanwhile: also when it is the one the search waits for, when the new
map needs a further tile, when the search's own download of it fails, and when a
neighbour's tile does not load. Nothing is fetched for a neighbour then, and a search
in whose every rest a tile comes ends.

`demo-pipeline.test.ts` covers `chunkFor` — four positions where the two
plausible computations diverge, plus a 1600-point sweep. The rest is covered
indirectly through `heat-colours.test.ts` and by the package gate's typecheck
against the real `osm-h3` API. Its remaining behaviour (fetch failure
collection, no-refetch) is worth a test with a fake source — see the follow-ups
doc.

It also holds **the snapshot's serialisability guard**, which lives here rather
than in `osm-store.test.ts` on purpose: `osm-store.ts` excludes the snapshot
from RTK's runtime scan on both the action and the state side, and a round-trip
of a fixture written next to the assertion would only prove the fixture is
serialisable. This drives the real producer and round-trips what it emits.

- The fixture is a **way**, not a node — a node scored too few adjacent cells to
  form a connected component, so `snapshot.regions` was `[]` and the guard never
  reached the only deeply nested part of `DemoSnapshot` (`outline` is three
  levels of array) nor its `minScore`/`maxScore`, which can be `±Infinity` and
  which `JSON.stringify` turns into `"null"` without a word. All three
  collections are now asserted non-empty.
- The comparison is `toStrictEqual`. `toEqual` ignores object type mismatch, so
  a class instance with plain data fields round-trips to an equal plain object —
  precisely what RTK's `isPlainObject` scan would have caught, so the
  replacement would otherwise have been weaker than what it replaced. A
  companion test asserts both halves of that difference, so loosening the guard
  back to `toEqual` fails a line rather than going quiet.

## `DemoSnapshot.timings` — stages 1–5, and why only five

`update` owns fetch, parse,
merge, score and derive; the terrain join, the mesh build, the structured clone
and the draw happen outside it and are added by the worker handler and the page.
**Reporting all nine from here would produce a "complete" breakdown quietly
missing four stages** — the plan's own failure mode, one level down.

- **REQUIRED, not optional.** `update` is the only producer of a snapshot and
  always measures, so optional could only mean "a future path dropped it
  silently". Hand-built fixtures use `ZERO_STAGE_TIMINGS`.
- **Per-tile source costs are SUMMED, never sampled.** A working set is 1–3
  tiles depending on how near a res-7 boundary the click landed, so sampling
  would divide the fetch stage by three exactly where the click is slowest and
  read correctly everywhere else.
- **`mergeMs` is clocked apart from `fetchMs` although `acceptTile` runs inside
  the fetch loop.** Stage 3 is the term predicted to grow across a session —
  `this.tiles` never evicts, so `mergeTiles` re-merges everything on every
  accept and clicking around is quadratic in tiles visited. Folded into
  fetching, that growth would be invisible, and it is the term nothing has ever
  measured.
- **`fetchMs` and `pipelineMs` are wall clocks, and `fetchMs` is what makes the fetch parts
  falsifiable.** `click-timings.ts` subtracts the loop's CRITICAL PATH
  (`fetchCriticalPathMs`) plus the merge from it and reports the difference as
  `fetchUnattributedMs`. Any set of plausible per-stage numbers adds up to
  something; only a separately measured whole can say the parts are wrong.
  - **It subtracted the per-tile PARTS until 2026-09-22, and that stopped being
    right on 2026-09-20** when the loop began fetching two tiles at once. The
    parts are sums over tiles that overlap, so they exceeded the wall clock and
    every multi-tile click printed as untrustworthy - the exact case the pool
    exists for. `fetchCriticalPathMs` is the busiest fetch worker's own total,
    i.e. the earliest the loop could have ended; on a single-tile pass it equals
    the sum of the parts, so no already-correct number moved.
- **`tilesUnmeasured` is a count, not an absence.** A fixture-backed run must
  not read as a click whose network cost nothing.
- **`featuresHeld` is `tilesHeld`'s missing denominator** (added 2026-08-31).
  It is the one measurement the perf ledger says would settle the unexplained
  1.5 s / 9.5 s gap between what a build extrapolates to and what a slow click
  costs — the recipe was written down on 2026-08-15 and had never been
  implemented.
  - Tile count alone cannot distinguish **seven small tiles from seven dense
    ones**, and the two live explanations differ precisely there: a latent
    quadratic that a branch merely exposed, versus code that genuinely got
    slower. `meshMs` rising as ≈T² against `tilesHeld` says the first;
    `meshMs` already seconds at one tile says the second.
  - **It costs nothing to read.** `AffordanceIndex.mergedFeatures()` returns
    its own `Map` uncopied, so this is a `.size`, not a traversal. An
    instrument that walked the thing it measures would not belong on the click
    path.
  - Surfaced by `click-timings.ts` beside `tilesHeld`, and **never dropped when
    zero** — a missing count on an empty pass would read as "the instrument is
    not there", which is the one reading that would waste a measurement
    session.
- Every duration is floored at zero, for the reason `elapsedMs` gives in the OSM
  package: a negative makes the reconciliation close by cancelling, so the gate
  that would catch a clock problem goes quiet exactly when it should shout.

Covered by `pipeline-timings.test.ts`.
