# `geo-event.ts`

**Purpose:** the pure half of the `GeoEvent` port — deterministic timed spawn
points on the heat map. Ported from
`GpsPlusSlamCs/Algorithms/GeoEvent.cs`.

## Public API

- `nextEventTime(now, { overlapMinutes })` — the next quarter-hour boundary.
  - `overlapMinutes` defaults to **5** and is applied BEFORE the rounding, so
    asking at exactly 10:15 returns **10:30**, not 10:15. The "an exact boundary
    maps to itself" property holds only at `overlapMinutes: 0`.
  - The overlap models "I am arriving now, do not send me to a spawn that is
    about to move". A user PICKING a time is not arriving, so a picker must pass
    `overlapMinutes: 0` or it will show a slot 15–20 minutes after the one that
    was asked for.
- `eventCandidates({ bbox, globalSeed, eventTime, count })` — seeded positions.
- `climbToLocalMaximum({ start, heatAt, neighbours, steps })` — `{ cell, left,
heat }`.
- `bestPickForTile({ bbox, globalSeed, eventTime, toCell, toLatLng, heatAt,
neighbours, steps, threshold?, batches?, houses?, onUndecided? })`: the best
  position in one tile, or `undefined`.
  - `toLatLng` inverts `toCell`; it is what lets a pick report WHERE THE EVENT
    IS rather than the seed the climb started from.
  - `threshold` is the per-cell bar, from the rule table's `__threshold__` for
    the category. Defaults to the multiplicative identity.
- `newGeoEventFor({ user, tiles, ... })` — `{ eventTime, picks, tilesSearched }`,
  one pick per tile that had a valid position, NEAREST TO THE USER FIRST.
  - `tilesSearched` is how many tiles were LOOKED AT, which is not
    `picks.length`: a tile that is all water is searched and yields nothing.
    Two devices can search different numbers, so the UI needs this to say "you
    have less loaded" rather than looking broken.
- `newGeoEventSteps(search)`: the same as `newGeoEventFor`, as `Steps` that may
  rest after each batch and after each tile. A tile without good ground takes ten
  batches. The lookups must answer after a rest as before it; a caller whose map
  changed meanwhile starts again.
- `EventHouses`: what a search asks about houses: `groundAt(cell)` for the kind
  of ground that is searched, and `hexagonOf(cell)`, the cells of its search
  hexagon. `createHouseMap` of `osm-h3/houses` answers the first. The optional
  `answered()` is told when a place has its answer, so that map tiles named on
  the way to it are not fetched.
- `QUARTER_HOUR_MS`.

Everything takes its inputs injected — no H3, no affordance index, no knowledge
of how far the heat reaches. That is what makes all of it testable in CI, and
what let it be written before the wide-heat work exists.

## Invariants & assumptions

- **Determinism is the feature.** Same seed and time give the same positions,
  forever. The seed is quantised to MINUTES exactly as the C# does — without
  that, a client whose clock is a second out computes a different position,
  which is the same failure as no determinism at all and much harder to notice.
- **Latitude and longitude are drawn from separately salted hashes.** One hash
  for both would lay every candidate on a diagonal.
- **`left: true` means "no answer", not "a weak answer".** A climb that stops
  where its own neighbourhood reaches unscored ground may simply have run out of
  map. An unfetched cell scores as the _identity_ — a plausible low number — so
  treating "no data" as "cold" places every event on the rim of whatever was
  loaded, with nothing reporting it.
- **Unscored neighbours are skipped during the climb, not fatal.** The first
  version abandoned on any unscored neighbour, which sounds cautious and is
  useless: the scored field is finite, so any climb near its boundary gave up
  immediately.
- **The climb compares NEIGHBOURHOOD heat**, as `GetHeatForTilePlusNeighbours`
  does — it walks towards a broad warm area rather than an isolated spike.
  - **So the winner is very often NOT the highest-scoring cell in sight, and
    this reads as a bug on the map.** It was reported as one from a live
    session: the marker sat on a cell whose tooltip said `battleArea = 1` with
    visibly higher-scoring cells directly beside it. Being SURROUNDED by
    strength beats being strong — a weak cell inside a warm cluster outranks a
    strong cell on that cluster's edge, because the edge cell's own
    neighbourhood reaches outward into the cold. Measured on the reported shape
    (a ring of 1.37 around a single 1, on a flat field of 1): the centre sums
    **11.96** against the ring's **10.85**, and the centre wins.
  - **The same property is what makes the quality gate mean anything.** The gate
    is `heat > neighbours(cell).length * threshold` — a sum over the
    neighbourhood — so one very high cell surrounded by identity ground FAILS
    it: a `4` among `0.5`s scores 8 against a gate of 9. An event is meant to
    land somewhere playable, not on one lucky hexagon.
  - **Nothing in the 2D map draws this metric**, which is why it is unverifiable
    from the picture: every cell is painted by its OWN score, and the marker's
    tooltip reports `heat`, which is already the neighbourhood sum but is not
    labelled as such. Both facts are pinned by
    "the winner is the warmest NEIGHBOURHOOD, not the warmest cell" in
    `geo-event.test.ts`.
- **Never in a house**, when `houses` are given: `newGeoEventFor`,
  `bestPickForTile` and `bestPickOverField` take them.
  - The warmest place outside wins. In a batch without one the next batch
    follows, as after a failed gate.
  - A place in a usable house counts only when no cell of its hexagon would do
    outside.
  - **Nothing is guessed then.** While a place that comes first could be in a
    house nobody knows yet, or a climb of the batch meets ground whose `heatAt` is
    `undefined`, the tile has no pick and no later batch is tried. `onUndecided` is
    called, and `tilesSearched` leaves the tile out. The next best place would
    have to move when the map comes.
  - So a caller can prepare one batch at a time: `toCell` is asked for all ten
    places of a batch before its first `heatAt`. It scores their ground there and
    answers `undefined` where map is missing, fetches that, and searches again.
    Without `houses` a climb that left the known ground is only passed over.
  - Once heat is unknown no house is asked, so `answered` is not called and what
    the heat waits for stays named. The scan of a whole tile reads all heat first.
- **It is bounded by `steps`**, because it runs in the worker and an
  ever-rising field would otherwise walk until the process died.

## Deliberate divergences from the C#

- **Determinism is within TypeScript only**. The C# seeds `new
Random((int)(globalSeed + nr + unixMinutes))` — .NET's subtractive
  generator, not reproducible in JS without porting a runtime's internals, and
  changed by .NET between versions. Positions will **not** match the C#.
- **The `heat > 9` quality gate IS ported, translated**. An earlier note here
  said it was not, on the grounds that "the C# heat map summed counts where this
  one multiplies rule factors". **That is wrong**: `HeatMapTile.Heat` is
  documented _"Starts at 1 as the neutral multiplication identity element"_ and
  accumulates with `Heat *= elemHeat` — the same product over the same rule
  table. So `> 9` is not a tuned number: it is 9 cells x an identity of 1, i.e.
  "strictly above an entirely baseline neighbourhood".

  The rule is now `heat > neighbours(cell).length * threshold`, derived rather
  than hard-coded — correct at H3's twelve pentagons too, where a cell has five
  neighbours. TWO CORRECTIONS LANDED 2026-08-05 and this paragraph used to state
  the pre-correction version:
  - **It said `> 7` while the code computed `neighbours().length + 1` = 8.**
    `gridDisk(cell, 1)` returns seven cells INCLUDING the centre and the sum is
    over exactly those seven, so the `+ 1` — written as though `neighbours()`
    excluded self — made the gate ~14 % stricter than this file claimed. Code
    and docstring disagreed for a round.
  - **The identity was hard-coded.** `threshold` now comes from the rule table's
    `__threshold__`, the same constant the MAP uses to call a cell usable
    ground. The shipped table declares none, so both are 1 and the two used to
    agree by coincidence rather than by construction.

  That 38 to 82 % of the ground passes, by place and category, is what a
  deliberately permissive gate does; rejecting unmapped and vetoed ground is its
  job, and finding the good spot is the climb's.

  **The gate assumes a SELF-INCLUSIVE `neighbours()`, and nothing enforces it.**
  `climbToLocalMaximum` sums `heatAt(cell)` plus each `around` while skipping
  `around === cell`, so it tolerates either convention — n cells for a
  self-inclusive one, n + 1 for a self-exclusive one — while the gate divides by
  `neighbours().length` as though the first were guaranteed. Correct for
  `gridDisk`; off by one cell for any injected `neighbours()` that excludes
  self, which is exactly what the old `+ 1` was written for.

## Known limit

Hill-climbing cannot cross flat ground. A field of mostly-identical scores gives
it nothing to follow, and the measured corpus distribution has a large mass at
and below the identity — so the quality of the spawn choice depends on the heat
map having broad gradients, which is worth checking on real data before relying
on it.

**And it can report one plateau twice**. Candidates are seeded in a tile's
bounding box, which overlaps its neighbours; two tiles' climbs can enter one
plateau from two sides and each stops on the cell it entered from — adjacent
cells, the same neighbourhood heat, two markers "a few metres apart".
`sameSpot` (below) merges those; a plateau wider than the caller's separation
can still be reported from both ends, because the climb still cannot cross it.

## One pick per spot — `sameSpot`

`newGeoEventFor({ sameSpot })` merges picks the predicate relates: ranked by
heat, then by cell id for an exact tie, and kept only when no already-kept
pick is the same spot. Nothing about the user enters the rule, so the
survivor of a merged pair is the same on every device that searched both
tiles — a nearest-wins tie-break would have moved the marker with a ten-metre
walk, which is the report this answers. The predicate is injected, like
`neighbours`, because this half does not know about H3; the demo passes
`isSameQuestSpot` from `spatial/resolutions.ts` (`gridDisk` membership within
`MIN_PICK_SEPARATION_STEPS`, no throw path). Absent, nothing is merged.

**What the merge costs the per-tile invariant.** Each tile's pick is still a
pure function of (tile, time). Coverage decides which tiles a device
searches, so a device that has not loaded the neighbour sees that tile's
pick alone and may show the other cell of a shared plateau: a disagreement
bounded by the separation, about a spot that is the same place. `GeoEvent`'s
docstring says so.

## Which tiles the caller offers

`newGeoEventFor` takes the tile list rather than deriving it, and that is a
deliberate divergence. The C# always uses the centre tile plus its three nearest
neighbours; with fetch-on-demand that could mean four Overpass fetches and
minutes of waiting. The worker starts with the CENTRE tile alone — whose data is
already loaded, because the user is standing in it — and can widen later without
touching this function.

A tile with no valid position is SKIPPED. The C# throws for the centre tile and
logs a warning for a neighbour; a tile that is all water genuinely has no event,
and an exception would take the other tiles down with it.

## `candidate` vs `position` — the distinction to get right

A `BestPick` carries **two** coordinates and they are not interchangeable:

- `candidate` — the raw seeded point the climb STARTED from. The C# names this
  `RawStartEventPos`. It is kept only so a caller can draw what the climb did.
- `position` — the centre of `cell`, where the climb SETTLED. **This is where
  the event is**, and it is the C#'s
  `geohasher.ToLatLong(bestPick.ExactGeoHash)` (`GeoEvent.cs:87`).

Anything user-facing — a marker, a distance, a direction — must read
`position`. Both defects this caused have been fixed and are pinned by tests:
the demo's map drew its winner marker at `candidate` while its tooltip quoted
`cell`'s heat, and `newGeoEventFor` ordered picks by `candidate` where the C#
orders by the settled position (`GeoEvent.cs:107`), so "nearest event" could
name the wrong tile.

`position` is REPORTED rather than left for each caller to derive from `cell`,
because two callers deriving it separately is exactly how they drifted apart.
`toLatLng` is injected alongside `toCell`, keeping the module free of H3.

## Tests

- `geo-event-houses.test.ts`: the rules for houses, no pick while one is not
  known or ground is missing, nothing changed where there is none, when a place has
  its answer, no more batches than `bestPickForTile` is told to try, and the same
  event in steps, one batch in each.

`geo-event.test.ts` — the four quarter-hour branches, determinism across seed,
time and minute-quantisation, candidate spread and containment, and the climb's
uphill / flat / bounded / left-the-field behaviours.

It also pins **why a low-scoring cell can win**, from a live report that read as
a bug: the fixture is the reported screenshot (a ring of 1.37 around a single 1)
and the centre is asserted to be both the weakest cell of the nine and the
climb's answer. Its counterweight asserts that a lone spike fails the gate, so
the two together say what the neighbourhood metric buys and what it costs. The
counterweight uses `steps: 0` deliberately — written with a real climb first, it
measured the wrong cell, because from an isolated spike the climb walks OUT to
the surrounding field, whose neighbourhood is warmer than the pit the spike sits
in.

For `newGeoEventFor` it also pins ordering by the SETTLED position (mutating
the sort key back to `candidate` fails exactly that test) and the longitude
cosine at 51° N, where the correction flips the order. Note that the ordering
tests use a position-PRESERVING `toCell`/`toLatLng` pair: an earlier
`toCell: () => "0,0"` collapsed every tile onto one cell, which was invisible
while the sort key was `candidate` and made the sort a no-op the moment it
became `position`. A constant `toCell` cannot test ordering at all.

The `sameSpot` merge has its own describe: no predicate keeps both picks,
the higher heat survives, an exact tie goes to the smaller cell id with the
user standing next to the other one, and an always-false predicate merges
nothing. Its fixture puts the two tiles' cells OUTSIDE each other's
neighbourhood ("0,0" and "3,0"): adjacent cells share most of their
neighbourhood sums, so a heat difference between them is not a difference
in what the climb compares.

`geo-event.property.test.ts` — two statements as properties: the SET of pick
cells is the same for every user position (only the order changes), and with a
predicate no result holds two picks it relates, every dropped pick loses to a
kept one by the rule, and the kept list is still nearest-first.

## `rankedPeaks` — the exhaustive alternative to climbing

`climbToLocalMaximum` **samples**: it drops candidates at random and walks each a
little way uphill, so it finds a peak only when a candidate lands on one.
Measured over a field with a single obvious maximum, the event landed on it
**0 times out of 24** — though see the caveat under "Wired but inert" below: the
instrument that produced that figure reads only the pick nearest the user, and
the peak is not in the tile that pick comes from.

Two attempts to widen the sampling were refuted on one invariant — **anything
that searches more of the tile must score more of the tile** — and the arithmetic
then pointed somewhere unexpected: a res-8 event tile holds only **343 res-11
chunks**, _fewer_ than a climb with useful reach needs (a 5-step res-11 climb
needs ~684 against a 488-chunk cache cap). Once all 343 are scored there is
nothing left to search for — the answer can be read off. Measured at **364 ms**
over 2 259 real features, which is a lower bound because no fixture holds a full
tile.

- **Separation is the difficulty, not the ranking.** The top cells of any real
  field are neighbours of each other — one hill yields its summit and the six
  cells around it — so a naive "top N" returns one place N times. Each pick
  excludes its own neighbourhood from those that follow.
- **Why N and not just the maximum**, which is the non-obvious half. Event
  positions **rotate every quarter hour** and must be identical across clients
  sharing a seed. Returning the single global maximum would make the event
  **static forever** — a regression against documented behaviour, dressed as a
  fix. The shortlist keeps the best ground always in the running while which of
  the good places wins still rotates.
- **Ties break by cell id**, so two areas of identical heat order the same way on
  every client. A result depending on `Map` iteration order would differ between
  clients that must agree.
- **`undefined` heat is skipped, not read as cold** — the `cellState`
  distinction between "nothing here" and "nobody looked".

## `bestPickOverField` — the pick built on the ranking

`rankedPeaks` says which places are good; this chooses between them, and the
choosing is the part with a claim in it.

- **Weighted by heat, not uniform over the shortlist**, and the difference is the
  whole feature. A uniform roll throws the ranking away: the best ground would
  win exactly 1 time in `EXHAUSTIVE_SHORTLIST` — 1 in 6 over a field with one
  real peak and five bumps, barely better than the sampling this replaces, after
  paying to scan the tile. On the fixture (a peak at 560 against five bumps at 84) weighting makes it **57 %** of quarter hours rather than 17 %.
- **Every shortlisted place stays reachable**, so the event still rotates. Both
  halves are asserted together: the peak's share, _and_ that all six places win
  some minute.
- **The same quality gate as the climb**, `heat > neighbours(cell).length ×
threshold` — shared so two gates cannot drift and put an event where the map
  draws empty ground. Failing it returns `undefined`, never a pick.
- **`candidate` equals `position`**, because nothing was climbed; the field is
  kept so `BestPick`'s shape is unchanged for the map, and `evaluated` reports
  genuine runners-up rather than the climb's discarded seeds.

**Wired but inert.** `demo-pipeline.ts` has the `cellsOfTile` wiring behind
`const EXHAUSTIVE_GEO_EVENT = false`, so the demo still climbs. The outcome test
that stays red until the flag flips is `geo-event-search-shape.test.ts` ("lands
on the peak far more often than chance", currently 0/24).

⚠️ **That 0/24 may be the instrument, not the search** (2026-08-11, from geometry
rather than a run). The test asserts on `picks[0]`, and `newGeoEventFor` sorts
picks by distance **to the user** across up to 7 searched tiles. In the fixture
the peak is 395 m from the user in the user's own tile, and the user stands ~30 m
from that tile's western edge with scored ground beyond it — so a neighbour tile
supplies a nearer pick and the peak's tile is never examined. **Print every pick
with its tile before drawing any conclusion from that number**, and note the same
instrument produced the climb path's 0/24 too.

Both paths stay live on purpose: the scan is measured at 364 ms over _one_ tile
and that is a lower bound, so the climb stays reachable and its tests keep
running rather than becoming a fallback nobody exercises.
