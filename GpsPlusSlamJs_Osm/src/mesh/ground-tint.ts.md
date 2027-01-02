# `ground-tint.ts`

## Purpose

The land-use ground tint: which mapped area paints which class into the
ground, in which colour and order, rasterised into a class index over the
build window. A port of the O2 painted-ground prototype
(`GpsPlusSlamJs_DesignSystem/labs/city-look/o2-painted-ground/`), with its
colours from a colour scheme. `three/ground-tint.ts` draws it.

## Public API

- `GROUND_CLASS_NAMES`, `GroundClass` - the 27 classes, in O2's order; the
  raster stores class `i` as byte `i + 1`, 0 for unpainted ground.
- `DEFAULT_GROUND_RGB` - the neutral ground, `0x6b7280` (OsmDemo's
  `GROUND_COLOUR`). `DEFAULT_LAND_USE_RGB` - O2's class colours, sRGB.
- `GROUND_CLASS_TIERS` - 0 zoning, 1 open land, 2 water, 3 surfaces.
- `groundClassOf(tags: unknown) -> GroundClass | undefined` - never throws.
  A building (other than `building=no`) paints nothing; any `water=*` is
  water; keys are read in the order water, waterway, natural, leisure,
  amenity, landuse, man_made, place; a pitch or track is what covers it (below); any `highway=*` + `area=yes` is a square (`isPedestrianArea`,
  exported: the pedestrian-area mesh reads the same predicate, so tint and
  mesh never disagree; widened from `highway=pedestrian` alone to the set the
  chosen O3 lab drew, a deliberate change of tint). Value tables are `Map`s,
  so `landuse=constructor` finds nothing inherited.
- `paintedPolygons(feature, frame)` - the ground a feature takes up as the paint draws
  it: its areas, or the band of a running track, whose loop is not filled. Read by the
  water, the pavements, the graves and the scattered trees.
- `isUnderPaint(feature, cls)` - whether an area lies under the ground that is painted,
  such as an underground car park.
- `paintOrder(entries)` - tier ascending, then area descending, then
  feature key: the last painted wins.
- `polygonAreaM2(rings)` - shoelace, outer minus holes.
- `groundTintPlan(box, texelM)` - the raster size; the texel grows so
  neither side exceeds `MAX_GROUND_TINT_SIDE` (2048). `RangeError` for a
  texel that is not positive and finite, or an empty or non-finite box.
- (internal) `groundTintEntries(features, frame)` - the classified areas with their
  ENU polygons and areas, and a count of `skipped` ones (a class but no
  polygon: an unclosed way, a relation that does not stitch).
- `buildGroundTint(features, {frame, window, texelM?, ground, landUse,
fieldTones, meadowTones, fieldBoundary, parcels?, builtUpGround?, denseTown?, looks?}) -> GroundTint` -
  `{width, height, texelM, originX, originY, classes, palette, shares,
skipped}`. `RangeError` for a bad texel, an empty window, a `landUse` map
  missing a class, or a tone list that is not exactly
  `FIELD_TONE_COUNT` / `MEADOW_TONE_COUNT` long. `parcels` (default true)
  paints farmland by parcel and meadows by tone, both outlined; false paints
  the plain class raster. `builtUpGround` (default false) paints what no
  land use covers as `residential` where buildings stand close
  (`built-up-ground.ts.md`); unmapped ground away from buildings stays 0.
  Buildings are the footprints the building mesh reads: outlines and parts,
  nothing below the surface. `features` is any iterable, read once.
  The open sea is painted as water where a coast line says so (`sea.ts.md`):
  over the districts (tier 0), which often run out into the harbour, and under
  every other class, so a mapped beach or pier stays. An area below the surface
  (a river in a tunnel, a deep car park) paints nothing. A negative `layer` alone
  does not put it there, for it is a drawing order: quays, squares and lawns under
  or beside a bridge carry one. Of 14 cities with 26 cells, 18 open areas are painted
  for that, the largest a hospital's ground of 13 ha. The price is a railway yard with
  a street deck over it (New York). A car park with a negative `layer` is a garage,
  unless it says `parking=surface`, `street_side` or `lane`; `parking=underground` is one without a `layer`.
- `DEFAULT_FIELD_TONES_RGB`, `DEFAULT_MEADOW_TONES_RGB`,
  `DEFAULT_FIELD_BOUNDARY_RGB` - derived from the default farmland and
  meadow (`field-parcels.ts.md`).
- `GROUND_TINT_PALETTE_LENGTH` - 44, the length of every palette.
- `DEFAULT_GROUND_TINT_TEXEL_M` - 2 m (the spike, below).

## Invariants & assumptions

- **A pure rasteriser**, not `OffscreenCanvas`: it runs in workers and in
  node tests and is deterministic. Even-odd scanline fill per polygon, holes
  included, sampled at texel centres, half-open on both axes. Crossings are
  bucketed per row, so a long ring costs its edges plus its crossings.
  `crossingX` in `spatial/point-in-ring.ts` interpolates each crossing
  upwards so reversing an edge cannot move the end of a span.
- `classes` is row-major with **row 0 at the SOUTH edge** of the window;
  `originX` / `originY` are the window's south-west corner in ENU metres.
- Only the window is rasterised; a polygon reaching outside paints nothing
  outside it.
- The result never depends on the order of `features` (the paint order is
  total).
- `palette` is sRGB, `GROUND_TINT_PALETTE_LENGTH` long: 0 the scheme's
  `ground`, 1-27 the classes, 28-37 the field tones, 38-41 the meadow
  tones, 42 the farmland boundary and 43 the meadow boundary (both
  `fieldBoundary`; two entries so each byte belongs to one class).
- `shares` count every byte to its class: a parcel tone and the farmland
  boundary to farmland, a meadow tone and the meadow boundary to meadow.
- Every default class colour has a chroma (max minus min channel) under 45
  (the heat ramp stays the loudest colour).

## The spike (RGBA8 with mipmaps against an R8 class index)

Throwaway, kept outside the repo. Reuss fixture, headless Chromium
(SwiftShader), 800 x 450, three views (OsmDemo's boot view at 226 m, a low
oblique at 25 m height, a grazing view at 6 m), each rendered at two camera
positions (steps 0.37 m and 1.3 m) and against a 4x supersampled reference.
Pixels differing from the reference by more than 12 summed levels: RGBA8
mipmapped 0.16-0.22 percent of the frame at both 1 m and 2 m texels; R8
nearest with a palette uniform 0.51-0.79 percent (2.3 to 4.9 times more, in
every view), its edges stair-stepped because an index cannot be filtered.
Memory at the 2048 cap: RGBA8 with mips about 22.4 MB, R8 4.2 MB; at
Reuss's 640 m window and 2 m texels the RGBA8 texture is about 0.55 MB.
Chosen: RGBA8 with mipmaps at 2 m (1 m measured no better at these views).
What would reverse the texel: a street-level view right at a class edge,
which the spike did not render.

## Cost per build (`ground-tint.bench.ts`)

Means on devbox-win11, Node 24, default colour scheme. Two sites: Heidelberg
Altstadt (dense, small land-use areas) and Lucerne Meggen (suburb, large
meadows and woods). Two windows each: the fixture's bbox, and the OSM demo's
largest window (4.8 km square, `TERRAIN_EXTENT_M = 2400`; the 2048-texel cap
coarsens the texel to 2.34 m).

- Heidelberg, fixture bbox (179 x 188 texels): rasterise 1.25 ms, texel
  expansion (`groundTintTexture`) 0.21 ms, class bytes 33.7 KB, texture
  134.6 KB plus 44.9 KB of mips.
- Heidelberg, 4.8 km (2048 x 2042): rasterise 83 ms, expansion 21 ms, class
  bytes 4.18 MB, texture 16.7 MB plus 5.6 MB of mips.
- Meggen, fixture bbox (320 x 320): rasterise 6.2 ms, expansion 0.68 ms,
  class bytes 102 KB, texture 410 KB plus 137 KB of mips.
- Meggen, 4.8 km (2048 x 2042): rasterise 90 ms, expansion 20 ms, class bytes
  4.18 MB, texture 16.7 MB plus 5.6 MB of mips.
- `buildCity` on the fixture bbox with and without the tint: Heidelberg 72.0
  against 66.8 ms, Meggen 24.0 against 22.8 ms (within the runs' 8-11 percent
  spread).

At the full window the cost is the cap, not the site: both sites land on
the same 2048-texel raster, so the rasterise is ~85-90 ms whatever the
density and the transfer and texture sizes are fixed. A caller that draws
no ground (the demo's AR) passes `groundTint: false`.

### With field parcels

Medians of 11 runs, parcels on against off, interleaved, on a machine
shared with other jobs (absolute numbers are noisy; the ratio is the
measure). Four sources: the two fixtures (no farmland; Meggen has
meadows), the map look prototype's OSM snapshot (a real rural area, 254
farmland and 293 meadow polygons, farmland 19-34 percent of the window) and
the bench's made-up site (farmland 72, meadow 24 percent: the worst case).

- Demo window, 4.8 km at 2.34 m (2048 x 2042): Heidelberg 69.5 against 76.9
  ms (0.90), Meggen 39.7 against 34.9 (1.14), snapshot 130.0 against 109.3
  (1.19), made-up 116.6 against 68.1 (1.71).
- 2.4 km at 2 m (1200 x 1196): Heidelberg 0.90, Meggen 1.09, snapshot 46.0
  against 36.4 (1.26), made-up 32.9 against 19.1 (1.72).
- 1.2 km at 2 m (600 x 598): Heidelberg 1.08, Meggen 1.17, snapshot 18.4
  against 12.6 (1.46), made-up 8.3 against 5.4 (1.55).
- Texel sweep at 2.4 km: at 1.2 m (2000 x 1994) snapshot 96.7 against 82.3
  (1.17), made-up 99.5 against 55.5 (1.79); at 3 m (800 x 798) snapshot 1.32,
  made-up 1.73.

So the parcels cost nothing where there is no farmland, about 1.2-1.5 times
on real farmland, and up to 1.8 times on a window of farmland only, where
every texel is computed instead of filled. The cost is per texel (a
projection and four compares), so it scales with the farmland share and
not with the parcel count.

### Boundary width

`FIELD_BOUNDARY_TEXELS` = 1, for parcel edges and outlines alike. Rendered
over the snapshot at 1, 2 and 3 texels, at 2.34 m and at 1.2 m: at the demo
texel one texel is 2.3 m, close to the prototype's 1.6-2 m strokes; two and
three texels read as heavy lines that crowd the narrow strips. What would
reverse it: a texel under about 1 m, where one texel is thinner than the
prototype's stroke and two read right.

## Tests

- `ground-tint.test.ts` - the class table (incl. a hard pitch as a court,
  inherited names, non-object tags), tiers and default chroma, paint order,
  area, raster size and cap, a park over a district with south at row 0, an
  unclosed line skipped, a missing class colour, O2's coverage floors at
  Meggen (74.9 percent, measured 76.9) and Reuss (90.7, measured 92.4), and
  `buildCity`'s `groundTint` (absent by default, the scheme's colours).
- `ground-tint.property.test.ts` checks both windings for a texel just
  west of a vertex. The oracle uses `containsPoint` at each centre,
  sharing the crossing arithmetic while checking the scanline spans and
  paint order separately on random polygons.
  It also checks input permutation and exact window coverage.
  With parcels: every texel centre equals an independent evaluation of the
  parcel rule (point in ring, `parcelAt`, the outline band) on random
  fields, meadows and parks. Two seeded runs and fields 10 and 20 cm beyond
  the window check outlines reaching the last row. Input permutation and
  two frames 5 km apart paint
  the same parcels. The oracle picks each field's cut axis by the build's
  own rule (`fieldAxisEdge`: the longest edge in a frame anchored at the
  ring's first vertex); exact squares placed through the frame's own
  conversion at 10, 23, 37, 52, 67 and 81 degrees pin that, since at 52, 67
  and 81 degrees the default axis of `parcelLayout` in the build frame is
  the perpendicular edge.
- `ground-tint.test.ts` ("buildCity's ground tint") - `CityOptions.parcels`
  reaching the tint: false paints exactly the plain raster, the default
  paints parcels.
- `ground-tint.test.ts` ("buildGroundTint at the sea") - the sea beside a
  coast, what stays over it, nothing from below the ground, and open areas with a
  negative `layer`.
- `ground-tint.test.ts` ("buildGroundTint with parcels") - parcel and meadow
  tones counted to their class, the outline on the ring, parcels off, a
  hole left unpainted and outlined, each look's own tones, a wrong tone
  count refused.

- `ground-tint.test.ts` ("buildGroundTint with built-up ground") - unmapped
  ground between close houses, a lone farm, mapped land use kept, underground
  footprints left out and parts counted, a one-pass iterable, off by default, midtown Manhattan, and `CityOptions.builtUpGround`.

## Field parcels and boundaries

A farmland polygon is filled span by span with `paintParcelSpan`
(`field-parcels.ts.md`): each texel takes its parcel's field tone, or the
farmland boundary within half a boundary width of a parcel edge. A meadow
polygon takes one meadow tone. The field's cut axis is the edge longest in
an ENU frame anchored at its own first vertex (`fieldAxisEdge`), not in the
build frame: the build frame's longitude scale depends on its latitude, so
a near-square field measured there could turn its axis 90 degrees between
two builds. Right after its fill, every ring of either
(holes too) is outlined with `fillPolylineBand` (`raster-band.ts.md`), the
band centred on the ring, so half of it lies outside the polygon and a
later polygon in the paint order paints over it as over any fill. Even if
the field misses the window and has no parcel layout, its outline can
still cover texel centres inside the window. The
tones are fixed counts, so every look's palette indexes the same raster.

## Looks

- `BuildGroundTintOptions.looks`: `GroundTintLook { ground, landUse, fieldTones, meadowTones, fieldBoundary }` per look (the caller passes its own colours as entry 0). The tint then carries `lookPalettes`, one palette per look in `palette`'s layout, each validated like `palette` (RangeError for a missing class or a wrong tone count). The raster does not depend on the colours, so it is painted once whatever the count; `classes` indexed through `lookPalettes[k]` is what a fixed build of look k paints. Absent: no `lookPalettes` key.
- The three side draws it from a class texture and a palette texture (`three/ground-tint.ts.md`, "Looks").
- Tests: `ground-tint.test.ts` ("buildGroundTint with looks"), `city-looks.property.test.ts`.

## Sports grounds

- A pitch or a `leisure=track` takes the class of its `surface`: grass and
  artificial grass `pitch`, tartan, rubber and clay `clay` (the red of a running
  track), asphalt, concrete, acrylic and the like `court`, sand and bare earth
  `sand`. Without one the sport decides: running and athletics tracks `clay`,
  sports played on hard courts nearly everywhere (basketball, tennis, ...)
  `court`, anything else `pitch`. In 22 city centres most tennis courts have
  no surface tag; the guess is wrong for a lawn or clay court there.
- **A track mapped as its line is a band**, also where the line closes: only
  `area=yes` says that the ring is an outline, and filling the loop puts the
  lawn inside it under the track. Its width is `width`, else `lanes` times
  1.22 m, else 6 m, and at least one texel. A `width` over 60 m is passed
  over (`mapped-width.ts`).

## Dense towns

- `denseTown` (default false) paints `town` where footprints cover at least
  `DENSE_TOWN_MIN_SHARE` of the ground around, over the unpainted ground and
  over `residential` and `commercial`: those name a use, not what lies on the
  ground. Every other class stays (`built-up-ground.ts.md`).

## The shore

- `BuildGroundTintOptions.shore` (default false): every water texel with land
  among its eight neighbours holds `GROUND_SHORE_BASE` (128) plus that land's
  value, and the tint says `hasShore`. For a page that draws the exact water
  (`water-surface.ts`) over the paint near the camera: a filtered sample past the
  exact edge then meets land alone, and no blurred blue shows beside it. It is
  still water in `shares`.
- Straight neighbours are asked before diagonal ones.
- `groundTintBox(window, frame)`: a window in ENU metres, as the raster has it.
- Tests: `ground-tint.test.ts` ("buildGroundTint with a shore").

## The detail of natural ground

- `BuildGroundTintOptions.detail(input)` (absent by default) is called once
  with the painted classes, the plan and the areas, before the shore is marked.
  It may add bytes to `classes` and gives one byte a texel, which becomes
  `GroundTint.detail`. `ground-detail.ts` has the one the library uses.
- Without the option the raster is byte for byte the same as before.
- Tests: `ground-detail.test.ts`, `bare-ground.test.ts`.
