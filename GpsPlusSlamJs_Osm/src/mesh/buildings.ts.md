# `mesh/buildings.ts`

## Purpose

OSM features to building volumes, honouring `building:part`.

## Public API

- `buildBuildingsSteps` is the same in steps ([`steps.ts`](steps.ts.md)), one per building.
- `buildBuildings(features, { frame, groundHeightM?, heightFor?, inventedRoofs? }): BuildingVolume[]`
  - **`heightFor`** (optional, from `withBridgeDecks`): the towers of a bridge
    are open where its roads and tracks run through them
    ([`tower-passages.ts`](tower-passages.ts.md)). Without it they are solid.
  - **`inventedRoofs`** (default false; `buildCity` passes true): every
    building the map says nothing about takes an invented roof or a flat lid
    at an invented height ([`invented-roofs.ts`](invented-roofs.ts.md)). A
    building with any roof or height tag, a part, an outline with parts, an
    outline not drawn because what stands inside it fills it, and a
    multi-polygon outline are drawn exactly as with the option off
    (`site-invented-roofs.test.ts` compares the bytes on every fixture).
  - **`onTownRoofs(readFlat)`** (optional): called once, before the first
    volume is built, with whether the buildings given read as a flat-roofed
    town (`townRoofsReadFlat`), also with `inventedRoofs` off; counted only
    when given.
  - **`onFallback(error, key)`** (optional): called at most once per outline
    key, with the first error that key met: a defect its invented-roof plan
    survived (the planner's `onDefect`), an invented roof whose mesh threw,
    or an outline whose build threw. A later error for a key already
    reported is not reported. `buildCity` counts these.
- `inventedRoofTotals(features, frame): Map<OsmFeatureKey, number>` - the
  invented height (base to top) of every building that takes an invented roof
  or lid, from the same planner and the same input as `buildBuildings`, for
  the obstacle index. The planner gives the same roofs in any frame
  (`invented-roofs.ts.md`), so `frame` only needs to be near the buildings.
- `inventedRoofPlans(features, frame, params?): Map<OsmFeatureKey, InventedPlan>`
  - every building's invented plan (roof or lid) from the same planner and
    input as `buildBuildings`, with optional planner parameters; what
    `inventedRoofTotals` reads, and what the parameter sweep test varies.
- `solidBuildingFootprints(features): SolidFootprint[]` — the same
  parts-else-outline selection, **in lat/lng and with no frame**, for
  [`nav/obstacles.ts`](../nav/obstacles.ts.md). Returns `{ feature,
parentFeature?, rings }` with rings as `x = lng, y = lat`.
  - **Shares `assignPartsToOutlines` rather than repeating it.** That function
    is generic over the footprint type because the rule is affine-invariant:
    crossing parity does not care about the frame, and the ENU map scales
    longitude by a constant `cos(lat)`, so the AREA ORDER a smallest-containing
    rule depends on survives too. Two implementations would drift, and the drift
    shows as an agent walking through a building that is plainly on screen.
  - **Skips volumes that are passable underneath, for TWO independent reasons.**
    - **`min_height > 0`**, unless the part is drawn down to the ground
      because it would float: the S3DB form for an arch or a gateway. Sealing the
      ground under one closes the route through it, and walking under a gate is
      the case the navigation design names.
    - **`building=roof`** — a canopy is a roof on posts. It needs its own clause
      because most canopies carry no `min_height` at all, so the first rule
      misses them, and they are not small: Cologne's station forecourt roof is
      **~16 200 m², the largest single outline in the whole corpus**, so
      treating it as solid puts a building-sized hole in the middle of the one
      site the demo opens on.
      - **The accepted cost, stated:** a roof mapped over solid walls becomes
        walk-through. That is rarer than the canopy case and fails towards
        movement rather than towards an invisible obstruction.
    - **Note the asymmetry with PICKING in the demo**: both of these are still
      DRAWN, and `GpsPlusSlamJs_OsmDemo` marks every drawn building chunk as a
      click blocker — so a canopy is navigable and still swallows a click. See
      `mesh-layers.ts` there; it is a known gap, not an inconsistency to "fix"
      by making these solid again.
  - **The skip happens AFTER the assignment, and that order is load-bearing:**
    filtering floating parts first changes which outlines get claimed, so a
    building whose only parts float came back solid as a whole outline while the
    extruder drew it as floating slabs. Caught by the corpus test at Cologne and
    Berlin; no hand-built fixture would have.
  - **No area cap** — measured, see below.
- `interface BuildingVolume` — `feature`, `parentFeature?`, `heights`, `mesh`,
  `roofIsApproximate`, `roofVertexRanges` (the roof block of each merged
  polygon in `mesh`), `roofMethods` (the ladder step that drew each polygon's
  roof, in the same order; the seeded palette colours the drawn roof),
  `footprint` (the first polygon's outer ring), `roofIsInvented` (true for a
  pitched invented roof; a lid has false and its invented `heights`),
  `outerRings` (every polygon's outer ring, which `buildCity` keeps the invented
  trees out of), `topHeightM`
  - **`roofIsApproximate` is the real flag from `buildRoof`, not a proxy.**
    Substituting "is the shape gabled or hipped?" is a _different_ claim: a
    gabled roof on an actual rectangle is exact, and that is the common case
    the roof approximation trade rests on — so the proxy over-reports every time.
    The demo counted it that way, which meant the counter that exists to check
    the census against real data was measuring something else.
  - **What it counts since the skeleton roof**: a ridged roof is
    exact when it is the tagged shape over the real outline, which a skeleton
    now draws for every footprint, so an L-shaped gabled house is exact. It is
    approximate for gambrel and round off a rectangle (drawn as plain
    gabled), a gabled roof that found no gable end or fell back to hipped, the
    box roof as a fallback, the full-height prism, and the flat cap of a roof
    that could not be built. With the box roof alone every non-rectangle would
    be approximate: on the 13 corpus fixtures 125 of the 508 ridged roofs were
    flagged, 48 after.

## Invariants & assumptions

- **One building never breaks the city** (2026-11-16). Each outline is built
  in its own try block (`isolated`): when its build throws, it is drawn as
  its plain volume from the tags, or skipped when that throws too, and
  `onFallback` hears of it. An invented roof whose mesh throws, for any
  reason (a roof that did not close, or a defect in its walls, soffits,
  build or placement), is drawn as a flat lid at the PLANNED top instead, so
  the obstacle index, which reads the plan, still matches the screen; when
  that lid throws too, the outline falls back to its plain volume and is
  still reported once. The planner already grants only roofs whose eave-0
  mesh closed, and draws that mesh, so this is the last guard. The planner
  isolates each house itself (`invented-roofs.ts.md`): a defect while
  planning one leaves it without a plan, so it is drawn plain here and the
  obstacle index takes its tagged height. A try block costs nothing while
  nothing throws; no city-build benchmark measured it. Not isolated: the
  parts and the tall structures (a defect there still propagates).

- **The base sits at the LOWEST terrain height under the outer ring, and the walls
  are lengthened to match.** Previously one sample was taken at the footprint
  anchor, which is only correct on flat ground: on a slope it cut the building into
  the hill at one end and floated it at the other. That was documented as a known
  seam and was tolerable while consumers rendered a near-flat 600 m terrain square;
  once terrain covers a city with real relief it becomes routine.
  - **Both halves are required.** Re-basing without lengthening drops the roof below
    its tagged height on the high side; lengthening without re-basing leaves the
    building floating on the low side.
  - **Accepted consequence:** on steep ground the wall is taller than `height=`.
    That is correct — the tag is measured from the building’s own base, not from the
    lowest terrain beneath it — and it is a deliberate change to existing output.
  - **Flat ground is byte-identical to before**, because the rise is 0. Pinned by a
    regression test.
  - Only the OUTER ring is sampled: inner rings are courtyards, inside the outer
    extent by definition, so they can neither lower the base nor raise the rise.
  - A non-finite sample is SKIPPED rather than compared, or one NaN from a provider
    would poison the whole building and a NaN position silently drops triangles.
- **A part with a `min_height` is raised by the rise as well**, like every roof:
  all heights of a building are measured from its highest ground, and only walls
  that stand on the ground run down to the lowest. Left at the lowest ground, an
  upper storey reached down over the storey below by the whole rise, two walls in
  one plane that flickered (104 m2 on one building in Prague).
  - **Not with nothing under it:** such a part keeps its height over the lowest
    ground, or it hovers over the low side (25 m at a hall in Singapore, 57 parts
    of 100 m2 and more in 13 cities). It counts as carried when another part that
    starts lower, or the outline where that is drawn, lies under at least half of
    it (an 8 x 8 grid over its bounds).
  - A part is raised either way when its tags or its outline's mean the air
    (`gapIsMeant`: a bridge, an arch, a roof).
  - The price: a tower on open ground with no part mapped below it has its lowest
    block hang down by the rise.
- **A wall mapped by its outline is no building here**, nor in the plans of the invented roofs, whatever its `building` tag
  (`wallArea`, [`sloped-walls.ts`](sloped-walls.ts.md)): its top follows the
  ground, and `buildBarriers` draws it. `solidBuildingFootprints` still holds it, so
  the ground under it stays blocked.
  - A wall that is a `building:part` still counts as one: it covers its outline,
    which is then not drawn, and it carries a part that stands on it. Only its own
    volume is left out.
- **ONE BASE PER BUILDING, NOT PER PART.** The ground is sampled over the outline
  **and every part assigned to it**, once, and every volume in that building is
  given the same `{ lowest, rise }`.
  - **Why it has to be shared:** `min_height` is measured from the BUILDING's base.
    Give each part the minimum under its own footprint and two parts of one building
    end up displaced from each other by the relief between them.
  - **This shipped, and it was visible on the demo's showcase building.** It was
    harmless for exactly as long as the sampled field was 600 m and Cologne-flat, so
    the rise was ~0 and every part got the same base by accident. Once the field was
    extended to 2.8 km of real relief, Cologne Cathedral's spires stopped merging
    into the model and started reading as separate low-polygon cones stuck on top of
    it.
  - **The outline is included in the sample even though it is not extruded.** It is
    part of the building's extent, and excluding it would make the base depend on
    which parts happened to arrive in this tile.
  - **A part with no containing outline keeps the per-footprint behaviour**, because
    there is no building to share a base with — which is also what makes the grouping
    safe to apply unconditionally: the fallback is exactly the old code.

- **Landmark detail is FREE if you honour `building:part` and `min_height`.**
  Cologne Cathedral is not a model file and not a special case — it is many
  `building:part` polygons, each with its own height and `min_height`. A naive
  one-polygon extrusion gives a box; the same extruder applied per part gives
  something recognisably cathedral-shaped, with no landmark database anywhere.
  That is why parts are first in the 3D work's ordering (24 % of buildings in
  the census) rather than an advanced feature.
- **A building whose parts FILL it is not extruded itself** — the parts replace
  it. Drawing both is the single most visible S3DB mistake: every detailed
  building gets a box drawn straight through it. Taken from OSM2World's
  `Building.java`, the most complete implementation of the schema anywhere.
  - **"Fill" is 90 % of the outline's area** (`PART_COVERAGE_TO_HIDE_OUTLINE`,
    sampled by `part-coverage.ts`; accepted recommendation 2026-11-07).
    Until then ONE part hid the whole outline, so a mapper who modelled only the
    tower lost the hall: Tower Bridge's north tower (7 % covered) drew only its
    turrets, the Cologne station hall (2 %) only its canopy.
  - **A half-filled outline is drawn WHOLE, under its parts**, on the same
    ground. That is OSM2World's rule too; streets-gl draws only the uncovered
    remainder, which needs a polygon difference this package does not have.
    The cost, measured on the eight corpus sites at 0.9: 34 outlines drawn with
    their parts, carrying 187 parts, of which **96 are no taller than the outline
    and so are hidden inside it** (68 of them the Tower Hotel's, whose 51 m
    outline is 80-90 % covered) and **12 share its roof height** (coplanar roofs,
    a z-fighting risk). The remainder polygon is the fix for both and is filed.
  - **Less is enough where the parts are the whole building**: any part when the
    outline says `building:part=no`, and 70 % when the highest part ends at the
    outline's tagged height. Why the height alone does not do is in the sidecar
    of `part-coverage.ts`.
  - **`BuildingVolume.enclosingFeature`** names the outline that a building WITH parts
    is nested in (a cathedral around its tower), so `buildCity` can ask it for a
    colour. A nested house without parts has none: a kiosk in a station hall is a
    building of its own.
  - **A dome without `roof:height` or `roof:levels` is a half ball**: as high as the
    radius of the circle with its footprint's area, under the same top, the walls
    ending lower. At most half of a building that stands on the ground, and all of
    a part that starts above it. 99 of 497 mapped domes in 22 city centres have no
    height, 24 of them wider than 10 m (20 m wide on Munich's Theatine Church);
    all of them got 5 m.
  - **`building=roof` and `building=carport` stand on posts** (`open-roofs.ts`),
    unless they have a `min_height` or no headroom.
  - **A part tagged `wall=no` is a plate**: its roof surface from both sides, no
    walls and no floor (the legs of a lattice tower are mapped so). On a whole
    building the tag is ignored: there it is used for other things.
  - **`partCoverageToHideOutline`** varies the threshold for sweeps and the lab.
    Swept 0.5 / 0.7 / 0.8 / 0.9 / 0.95: outlines drawn with parts 20 / 23 / 29 /
    34 / 37, parts swallowed 20 / 21 / 26 / 96 / 101, coplanar roofs 8 / 9 / 10 /
    12 / 16. The low-coverage outlines that motivated the rule (Tower Bridge,
    Cologne station) are drawn across the whole range; the jump at 0.9 is one
    building (the Tower Hotel). 0.9 kept as decided; 0.8 would spare the Tower
    Hotel, and the remainder polygon makes the choice matter much less.
- **A part never floats** ([`floating-parts.ts`](floating-parts.ts.md)).
  Coverage is measured in plan, so parts that all start high hide the outline
  that was the shaft. A part above gate height (15 m) that no chain of touching
  volumes holds is extruded from the roof below it, or from the ground, never
  from below its outline's own `min_height`, and its `heights.minHeightM` is
  that base. Tags for a roof, a bridge or the like
  keep the part's own gap, not that of the block it hangs on. `solidBuildingFootprints` asks the same function, so a part
  drawn down to the street also blocks it. No building in the captured cities
  changes.
- **A tall structure its parts fill is not drawn either**. The Südturm area
  holds its spire's parts up to 155 m; a prism over the area hid them. The
  parts whose point lies inside must cover it by the same 90 % rule
  (`partCoverage`): "any part inside" hid a whole shaft for one small canopy at
  its foot. The Südturm is 100 % covered (25 parts) and still goes; a partless
  tower is still drawn.
- **Nested outlines count toward the enclosing outline's coverage**. Parts go to
  the smallest containing outline, so a cathedral whose tower is its own nested
  outline never saw the tower's parts, and at a nave share under 90 % the 157 m
  outline was drawn as a box through the model. An outline's covered ground is
  now its own parts plus every outline nested in it, at any depth, by its own
  polygon, plus their parts.
  - **Nesting** is the smallest OTHER outline containing an outline's
    representative point, ranked strictly above it on (area, key), so the
    relation is a forest: identical duplicates cannot be each other's parent.
  - **Only an outline with parts somewhere (its own or a nested one's) is a
    candidate.** Nesting alone hides nothing, which keeps the removed nesting
    rule's kiosk deletions out (see below).
  - **Measured on the 13 fixtures** at 0.9: one volume changes, Tower Bridge's
    "Northern Gate" `way/934173812` (205 m², 6 m), which is a near-duplicate
    of the Middlesex Abutment outline `way/367654296` (204 m², 22 m, with
    parts) and was drawn invisibly inside it. Swept 0.5-0.95: the same one,
    plus `way/367654912` at 0.5 and 0.7 only. Build time unchanged within
    noise at fixture scale (interleaved runs 168-195 ms against 162-181 ms; a
    7 x 7 tiling of a fixture adds a few hundred ms at most).
  - **The cost of the rule, stated:** an enclosing outline covered by a nested
    outline that is itself drawn is hidden like one covered by parts, so a
    taller enclosing outline over a lower nested one would lose its height.
    None occurs in the fixtures.
- **Every polygon of a multipolygon is drawn**, merged into ONE volume with one
  key, because consumers index volumes by feature key. Every outer of an outline
  is indexed for the part assignment, under the outline's whole area. The
  obstacle path emits one solid footprint per polygon.
- **A part with no containing outline is still extruded.** A tile boundary can
  deliver a part without its parent, and dropping it would erase the building.
- **Containment is tested on a representative point, not on every vertex.** Parts
  routinely share an edge with their outline, so an all-vertices test would
  reject the common case on a floating-point tie. A concave part whose centroid
  falls outside is extruded standalone — visible, and not wrong.
- **A part goes to the SMALLEST containing outline, ties broken on feature
  key.** This was "the first containing outline", which with NESTED outlines
  made the result depend on the order Overpass serialised the payload in. Area
  expresses what is meant — the most specific claim about this piece of ground —
  and the key tie-break makes the build a property of the data rather than of
  its transport.
  - **`buildings.property.test.ts` is what keeps that true**, and it goes red the
    moment the rule is replaced by "first" again.
- **The part→outline assignment is INDEXED, not scanned (2026-08-22).**
  `smallestContaining` walked every outline for every part, so the work was
  `parts × outlines` and both grow with the working set — the same cross product
  `annotatePoiHosts` had, found by the same profile and answered by the same
  `host-grid.ts`.
  - **Safe for a stronger reason than the host join.** That one depends on
    candidate ORDER (first enabled host wins), so its index must promise
    ascending output. This rule picks by smallest area with an explicit key
    tie-break, so it is order-independent by construction and needs only the
    grid's superset guarantee. The bounds test and the ray cast are unchanged and
    still run, so the answer cannot differ.
  - **Measured, devbox-win11** (Node 24.14.1): the hot path itself —
    `assignPartsToOutlines` plus `smallestContaining` — went **~102 → ~24 ms per
    call at k=4, −76 %**, dropping out of the profile's top ten entirely.
    `buildBuildings` **487.65 → 430.08 ms (−11.8 %)**, diluted by the extrusion
    work around it; `solidBuildingFootprints`, which is little more than this
    rule, **156.20 → 85.95 ms (−45.0 %)**.
  - **The first attempt made `solidBuildingFootprints` 16.8 % SLOWER**, and the
    reason is worth keeping: `host-grid.ts` had a pitch floor in METRES, while
    this function is generic over the frame and passes **lat/lng degrees**. One
    cell then covered the planet, so the index pruned nothing and charged its own
    overhead. Nothing failed — it was caught only because that caller happened to
    be benched. `host-grid.ts` is now unit-free and pins that with a test.
- **The nested case is fixed by the smallest-container rule ALONE**, through the
  pre-existing "an outline with parts is not extruded" line. Cologne Cathedral's
  `way/645732604` (`building=tower`, height 157, "Nordturm") drew as a solid 157
  m prism through the modelled cathedral because the cathedral had claimed the
  tower's parts; once each part goes to its smallest container, the tower owns
  `way/207377042` and is suppressed like any other modelled building.
  - **A SECOND RULE WAS WRITTEN AND REMOVED, and the reason is the useful part.**
    "Suppress any outline nested inside a strictly larger outline that owns
    parts" reads like the same idea one level up. Measured on this repo's corpus
    it suppressed **nothing** the line above had not already suppressed, cost
    **0.8–4.6 s per build** at res-7 scale, and **deleted four legitimate
    buildings**: an `industrial` under the cathedral and three Heidelberg
    `kiosk`s. It also treated a courtyard as solid, so a building in the hole of
    a modelled multipolygon vanished.
  - **Nesting does not imply duplication**, which is the whole error. A kiosk in a
    station concourse is a building.
  - **The measurement that misled the first attempt is still true and is not the
    point:** the Nordturm's `Sockel` (`way/206020152`, 5.146e-8 deg²) is wider
    than the tower way above it (2.970e-8) and stays with the cathedral. The part
    that decides the outcome is the **unnamed** `way/207377042` — searching the
    fixture by the name "Nordturm" is what hid it.
- **`man_made=tower` without a `building` tag** is drawn by the tall-structure
  pass (`tall-structures.ts`), unless its parts fill it (above).
- **`type=building` relations are NOT read.** The header once said role `part`
  was supported; nothing read it. Measured 2026-11-07: the relations carry
  essentially only `type` (0 of 37 in a Cologne tile, 4 of 188 in Dresden carry
  `building`), so only an unkeyed `relation["type"="building"]` selector catches
  them, which `overpass-query.ts` bans on purpose; the probe timed out or
  returned 502 on three of five mirrors. A part mapped outside its outline is
  drawn on its own. Filed, not fixed.
- Non-buildings are ignored; a feature whose geometry cannot be built is skipped
  rather than throwing, matching the rest of the package.

## Why there is no area cap on outlines

A footprint-area threshold above which a `building=*` outline stops counting as
solid would stop a castle-sized outline sealing its own courtyard. **Measured
against `testdata/sites/`**, no such threshold exists, on two counts:

- **The hazard is not in the corpus.** Heidelberg's defensive castle
  (`way/254154168`, `historic=castle`, `castle_type=defensive`) carries **no
  `building` tag at all**, so it never becomes a volume under any rule. The way
  the design cites as the trap — `historic=castle` also tagged
  `building=university` (`way/32200575`) — is **533 m²**: a wing, not a bailey.
- **A cap would break real buildings.** The largest outlines the parts rule
  leaves standing are Cologne's train station (~14 000 m²), a Berlin office
  block (~10 200 m²) and Tokyo's Keio department store (~7 200 m²). Any cap low
  enough to catch an enclosure makes all three walk-through, which is a louder
  bug than the one it prevents.

`testdata/sites/site-building-obstacles.test.ts` pins both facts, so a corpus
refresh that introduces a real enclosure fails rather than inheriting this
answer quietly.

## Examples

```ts
const frame = enuFrameAt(userPosition);
const volumes = buildBuildings(index.mergedFeatures().values(), {
  frame,
  groundHeightM: (p) => terrain.at(p) ?? 0,
});
const batch = mergeMeshes(volumes.map((v) => v.mesh));
```

## Tests

- `tower-passages.test.ts` - a bridge tower is open for its road; all else stays.
- `../testdata/sites/site-invented-roofs.test.ts` - with `inventedRoofs`: the
  roofed counts (Meggen 225 of 226; Heidelberg 197, 195 ways and 2
  relations; Midtown and Park Slope 0), every other volume byte-identical to
  the off build, every invented top drawn at `topHeightM`, and
  `inventedRoofTotals` equal to the drawn heights, on all 12 sites.
- `buildings.isolation.test.ts` - the mesh call mocked to throw: a
  `SkeletonFailure` and any other error both draw a lid at the planned top
  (the height the obstacle index holds), `onFallback` hears each once and a
  house whose plan and build both had a defect once, the neighbour is drawn
  as built, and `buildCity` counts the fallback.
- `invented-roofs.planner-isolation.test.ts` - a defect injected into one
  house's skeleton or roof mesh: the planner, `buildBuildings` and the
  obstacle index all survive, the house is drawn as another roof, a lid or
  its plain volume, the index holds the drawn height, and `onFallback`
  hears of it once.
- `part-coverage.test.ts` — the covered share (courtyards, overlaps, two outers,
  frame independence as a property).
- `s3db-parts.test.ts` — a half-filled outline drawn (synthetic and Tower
  Bridge), a filled one not, the Südturm not a prism, a tower with one small
  part kept, nested outlines counted (a synthetic cathedral, shares 5-30 %,
  parts only in nested outlines, a part-less nested outline, the kiosk pin and
  a property over split and input order), two outers drawn, and the city
  window per building.
- `floating-parts.test.ts`, `floating-parts.property.test.ts` - no tower drawn as its top alone, and every gap
  that is meant kept.
- `s3db-drawn-top.test.ts` — every volume drawn up to its reported top over
  the 13 fixtures; a known failure until the skeleton roof, count pinned.
- `buildings.test.ts` — the outline-with-parts suppression, an outline with no
  parts, a part with no parent, the part carrying its own height, and
  non-building features being ignored.
- `nested-outlines.test.ts` — the nested case, against the checked-in
  `cologne-cathedral` extract plus synthetic three-level nesting. The two rules
  are asserted **separately**, so a failure names which one broke.
- `buildings.property.test.ts` — the build is invariant under permutation of its
  input. Shuffles the real fixture rather than generating nested OSM buildings,
  because a generator for that would be a larger and less trustworthy artefact
  than the extract this project already captured.
- `../testdata/sites/site-geometry.test.ts` — the coarse geometry gate across all
  six corpus sites. The cathedral's volume count moves by one with this change (156 to 155): the Nordturm outline stops being drawn.
