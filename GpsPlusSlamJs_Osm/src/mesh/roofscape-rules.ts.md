# roofscape-rules.ts

## Purpose

The pure decisions of the invented roofscape: which untagged building gets an
invented roof, which is refused one (by class, by footprint size or by its
neighbourhood), how high each stands, which of its walls stand against a
neighbour's, which wing ends take a gable, and where the eave ring of an
overhanging slope runs. No meshes and no three.js; `invented-roofs.ts` turns
the answers into geometry.

## Public API

- `RoofscapeParams`, `ROOFSCAPE_DEFAULTS` (frozen): every number the rules use,
  each documented on the interface. The defaults are the ones the city-look
  prototype was chosen with (gables on 72 % of houses, slopes tan 0.62-0.9 with
  a floor of 0.36, a 5.5 m maximum rise, a 0.32 m overhang, a 200 m
  neighbourhood, a 2 500 m2 large-footprint net).
- `keepReason(tags, { hasParts, belowSurface, heightLimitM })`: why a building
  keeps the library's own volume (`"part"`, `"below surface"`, `"parts"`,
  `"tagged roof"`, `"floating"`, `"no roof by class"`, `"tall"`), or
  `undefined` when it gets an invented roof. Any roof tag wins, but for floors in
  the roof without a shape (`roofFloorsRiseM`). The planner
  asks a second time with `tallLimitM` for a `"tall"` one (below).
- `roofFloorsRiseM(tags)`: the roof's height where `roof:levels` is above 0 and no
  `roof:shape` is mapped: `roof:height`, else 3 m per floor. `undefined` otherwise.
- `isHouseRoof(shape)`: a mapped sloped roof that is no vault, dome or slanted lid.
- `pointsWithin(points, radiusM)`: the search behind the neighbourhoods, for
  [`roof-colours-nearby.ts`](roof-colours-nearby.ts.md).
- `isSacred(tags)`: church or chapel; steep and always granted.
- `inventedEaveHeightM(tags, areaM2, key)`: the tag's height, else a seeded
  wall height by class and size (2.5-10.5 m in all cases).
- `refusedHeightM(tags, areaM2, key, prior, params)`: a refused building's
  height; in a flat neighbourhood stating enough heights, a seeded value
  between its neighbours' quartiles.
- `inventedRoofRefusal(tags, areaM2, prior, params)`: why a candidate gets a
  flat lid (`"flat by class"`, `"large footprint"`, or the prior's `why`), or
  `undefined`.
- `neighbourhoodPriors(entries, params)`: a `NeighbourhoodPriors`, whose
  `get(key)` gives the building's `NeighbourhoodPrior` from tags alone
  (`undefined` for an unknown key). Tagged roofs nearby decide first (one vote per building: an
  outline's tagged parts vote through it); else a neighbourhood whose outlines
  mostly state three storeys or more reads as flat; else nothing is known.
  An entry's optional `xScale` and `yScale` (true metres per frame metre east and north, default 1)
  makes the radius a ground distance, so a caller planning in an
  equirectangular frame gets the same neighbours wherever the frame lies.
  - `roofsArePitched(key)`: the same question for a tall house, answered on
    evidence alone (next section).
- `townRoofsReadFlat(entries, params = TOWN_ROOF_DEFAULTS)`: whether a whole
  town reads as flat-roofed, for the COLOUR of its roofs (which roof shapes
  are invented stays a matter of the 200 m around each house). In order:
  1. At least 10 stated heights, and 15 % or more of them 40 m or higher:
     flat. A building has one height, the highest that it or one of its parts
     states. A part that stands in no outline counts as a building.
  2. At least 10 tagged roofs: flat when half of them or more are flat. A
     building's parts vote once. `skillion` has no vote: it is the slanted lid
     of a new block as often as a shed's.
  3. Fewer: flat when there are at least 10 buildings (outlines, and parts in
     no outline) and half of them or more state 9 m or higher.
  4. No evidence: not flat.
- `simplifyRing(ring, toleranceM)`: drops near-collinear corners, never below a
  triangle.
- `sharedWalls(ring, owner, segments, params)`: per wall, whether another
  owner's wall runs along it (within `sharedGapM`, over `sharedMinShare` of
  its length, parallel within about 11 degrees).
- `chooseGableEnds(candidates, ring, shared, params)`: the gable walls: not
  shared, `gableMinM`-`gableMaxM` long, longest first, never two adjacent.
- `offsetRing(ring, offsets)`: each wall moved outward by its own offset
  (outward for a counter-clockwise ring); `undefined` for a corner that cannot
  follow (nearly straight walls with different offsets, a mitre longer than
  four times the largest offset, a degenerate wall, a length mismatch).

## Invariants and assumptions

- Tags always win: every rule applies only to a building the map says nothing
  about, or only how many floors its roof has.
- Never a place name: a flat-roofed district is recognised from the tags
  around a building, so the rule is the same anywhere.
- Stable: every invented value is `mixedUnit(key, salt)` of the feature key,
  so reloads, devices and moved windows draw the same house.
- A prior is counted when `get` first asks for it, then remembered: only
  buildings that could get an invented roof read one, and in a dense city
  counting every entry was a noticeable share of the whole build. With two
  entries of one key the later one counts.
- `neighbourhoodPriors` does not depend on the order of its input and finds
  exactly the neighbours a scan of every pair finds (grid of cell size
  `priorRadiusM` plus the slack below, times the largest stretch of either
  axis, `1 / xScale` or `1 / yScale`, 3x3 cells searched). Non-finite centres are left out of the
  grid.
- The neighbourhood reaches a micrometre past `priorRadiusM` (both the
  distance test and the grid cell). Two frames reach the same ground distance
  by different float paths: in a frame stretched by `k` the prior multiplies
  the east-west difference `x1 * k - x0 * k` by `xScale = 1 / k`, which can
  differ from `x1 - x0` by about 1e-14 m, and without the slack a neighbour
  exactly at the radius (common with whole-metre coordinates: 160 m east and
  120 m north is exactly 200 m) voted in one frame and not in another, which
  could flip a neighbourhood across the evidence floor. The slack in the cell
  size matters on its own: without it a point at an exact multiple of the cell
  can round into the cell below and fall out of a neighbour's 3x3 search. Frame invariance therefore holds
  for every pair except one within float noise of radius plus a micrometre.
- Rings are ENU metres, unclosed (no repeated last corner).

## Houses of 14 to 30 m

- Up to `heightLimitM` a house gets a roof unless something speaks against it.
  From there to `tallLimitM` only where at least `priorMinEvidence` mapped roofs
  are found and most are pitched: within `priorRadiusM`, else within
  `wideRadiusM`, where buildings stating less than `tallM` have no vote. Above
  `tallLimitM` never. A house that gets none keeps the library's volume.
- `skillion`, `round`, `dome` and `onion` have no vote here: a modern centre maps
  few roofs, and those are its slanted lids and station vaults.
- Measured on map data of 2026-12-23, one resolution 7 cell around each of 22
  city centres: how many of the houses without a mapped roof get one.
  - Pitched: Vienna 1017 of 1311, Prague 687 of 857, Amsterdam 4860 of 6122, Berlin
    1134 of 1277, Munich 210 of 245, Porto 200 of 234, Paris 1865 of 2814, Lisbon
    545 of 848, Venice 154 of 234.
  - Flat: New York 0 of 2367, Barcelona 0 of 4034, Chicago 1 of 38, Delhi 0 of 10,
    Tokyo 12 of 737, London 30 of 460.
  - Between: Cologne 89 of 237, Hamburg 109 of 339, Budapest 291 of 389, Sydney 80
    of 370, Zurich 35 of 51, Bern 15 of 47.
- How often it is right, on the houses whose roof is mapped, each judged by its
  neighbours (a count from the tags alone, all shapes voting): Vienna 87 %, Prague
  91 %, Amsterdam 88 %, Berlin 85 %, Porto, New York and Venice 100 %, but Cologne
  69 %, Hamburg 71 % and Budapest 59 %, where flat and pitched stand side by side.
- The parameters, swept in the same count (houses up to 25 m):
  - `wideRadiusM` 200, 400, 600, 800: Amsterdam 1614, 4009, 5166, 5265 and Paris
    120, 408, 1327, 1980 with the same hit rate; New York and Barcelona stay at 0.
  - Low houses voting there too: Barcelona goes from 0 to 10, Tokyo from 47 to 176. Without them in the near circle as well: Cologne falls to 59 %.
  - `flatShareMin` 0.4 and 0.6: the hit rates move by about 5 points; 0.4 more
    than doubles Tokyo's roofs.
  - `tallLimitM` 20, 25, 30, 40: a flat roof is drawn pitched for 144 of 876
    mapped houses from 20 to 25 m, 42 of 279 from 25 to 30 m and 18 of 125 from 30 to
    40 m. So the data set no limit; 25 left a third of old Vienna flat, whose
    houses end between 25 and 30 m, and above 30 m stand hardly any old houses.
  - Every shape voting: Tokyo 196 of 546 instead of 9, Vienna 740 of 866 instead
    of 727.

## Houses with floors in the roof

- `roof:levels` above 0 without a `roof:shape` says that the roof is not a lid, and
  not which roof it is. Such a house is asked like an untagged one, without
  `tallLimitM`, and its roof is as high as its floors: the slope is as steep as
  they need, up to `sacredTan`, and at most half of a stated height is roof.
  `roof:levels=0` stays flat, and so does `roof:height` alone.
- 4 400 houses in 22 cities (map data of 2026-12-23). Pitched now: Vienna 1054 of
  1412, Munich 705 of 721, Berlin 349 of 395, Bern 233 of 280, Zurich 203 of 228,
  Hamburg 164 of 271, London 110 of 329, Paris 28 of 73, New York 0 of 12, Barcelona
  0 of 31.
- **How often it is right:** of 898 such houses whose mapped shape was hidden from the
  rule, 82 % were drawn right. Always sloped would be right for 95 %, since the tag
  itself says it. The neighbours are asked all the same, so that a town of flat roofs
  stays one.

## Why a town's roof colour has one answer

- An answer per building (the 200 m prior) draws the rule's edge on the map:
  whole blocks of red roofs meet whole blocks of pale ones along a straight
  line (Barcelona's Eixample), and an old town of red roofs gets pale patches
  (Vienna). One answer per build has no such edge inside the build.
- Measured on map data of 2026-12-20, one resolution 7 cell around each
  centre: flat among the votes of tagged roofs, then towers among the stated
  heights.
  - Clay: Heidelberg 9 % of 497, 1 %. Vienna 30 % of 795, 1 %. Kyoto 40 %
    of 67, 1 %. Marrakesh has 9 tagged roofs and 163 heights on 8 495
    buildings: no evidence.
  - Flat: London 72 % of 600, 5 %. Barcelona 77 % of 97, 1 %. Manhattan 96 %
    of 1 624, 25 %. Hong Kong 50 % of 58, 41 %: its towers decide.
- So the flat share separates them anywhere from 41 % to 72 % and the tower
  share from 6 % to 41 %.
- A town of flat-roofed low houses without roof tags keeps clay: nothing in
  its data says otherwise.

## Examples

```ts
const priors = neighbourhoodPriors(entries, ROOFSCAPE_DEFAULTS);
const keep = keepReason(tags, {
  hasParts: false,
  belowSurface: false,
  heightLimitM: ROOFSCAPE_DEFAULTS.heightLimitM,
});
if (keep === undefined) {
  const refusal = inventedRoofRefusal(
    tags,
    area,
    priors.get(key),
    ROOFSCAPE_DEFAULTS,
  );
  const eave =
    refusal === undefined
      ? inventedEaveHeightM(tags, area, key)
      : refusedHeightM(tags, area, key, priors.get(key), ROOFSCAPE_DEFAULTS);
}
```

## Tests

- `roofscape-rules.test.ts`: the keep reasons, the refusals, the heights and
  their bands, part votes collapsing into their outline, the tall
  neighbourhood, a neighbour exactly at the radius in a stretched frame (in
  the distance test and across a grid cell edge), a count only for an asked
  key and only once,
  shared walls, gable choice, offsets.
- `roofscape-rules.property.test.ts`: priors are order-invariant, equal a
  brute-force scan, equal the whole rule counted up front over cities with
  parts and repeated keys whatever is asked in whatever order, and do not move when a frame stretches east-west and
  `xScale` undoes it; a zero offset is the identity; the untagged eave stays
  within 2.5-10.5 m; the town's answer does not depend on the entries' order,
  and a skillion roof counts as an untagged one.
