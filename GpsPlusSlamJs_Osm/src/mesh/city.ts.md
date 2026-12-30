# `city.ts`

## Purpose

The city a renderer draws, from OSM features and a ground: buildings (parts in
place of their outlines, with the barriers drawn among them), coloured per
feature, merged per chunk for culling and carrying the shell attributes; and
the trees. It was assembled inline in OsmDemo's worker until the globe lab
became this package's second consumer (the globe uses the library's public
API only). On request it builds the roads and paths too (the globe draws
what OsmDemo draws). Plates, region slabs, POI
markers and the cell grid stay with OsmDemo, which builds them around this on
the same ground.

## Public API

- `cityGround(frame, field?) → CityGround` - `{ frame, groundHeightM? }`:
  the field's `heightAt` at a position's ENU metres, or flat (no sampler)
  without a field. One derivation, so every layer stands on one surface.
- `buildCity(features, ground, { window }) → City` - `{ volumes,
knownVolumes, barriers, knownBarriers, buildings, trees, furniture, roads, roadCount,
fallbackBuildings }`. `fallbackBuildings` counts the
  buildings not drawn as built (a roof drawn as a lid because its mesh did not
  close, a house drawn plain because planning its roof hit a defect, or an
  outline drawn plain or skipped because its build threw; `buildings.ts.md`),
  over every building built, `withinM` or not, except skipped ones. A count only: the errors stay
  in the build (a consumer that wants them passes `onFallback` to
  `buildBuildings`). `window` (a lat/lng
  `Bbox`) is REQUIRED: the
  bounding box of the data the caller fetched; everything the city builds
  stays inside it. RangeError without it. The invented trees of woods,
  orchards and tree rows are not built here: `forest-tiles.ts` plants them
  one map tile at a time.
- `furniture` are the placements of `buildStreetFurniture` (lamps, bollards,
  benches, bins from mapped nodes; input order), of the kinds in
  `options.furniture` (default all four; `[]` builds none, which the globe
  passes), kept within the window and `withinM`. Never obstacles, and they
  change nothing else the city builds (pinned).
- `volumes` and `barriers` are the builders' own results (a caller
  that needs them, OsmDemo for its POI hosts and counters, does not build
  twice); `buildings` are `MeshChunk`s with per-vertex `colors` (LINEAR light,
  `linearChunkColours`; `roads` stay raw sRGB),
  `featureRand` and `height01`; `trees` are `TreePlacement`s.
- **A face two of them share is drawn once in `buildings`**
  ([`doubled-faces.ts`](doubled-faces.ts.md)), or it flickers in both colours;
  the meshes in `volumes` and `barriers` stay whole. The chunk a volume goes to
  and its `featureRand` come from the whole mesh. `height01` runs over what is
  drawn of it.
- `buildCity(features, ground, { withinM })` keeps only volumes, barriers
  and trees whose own position (a mesh's centroid, a tree's placement) lies
  within `withinM` metres of the origin in both directions. **A building is
  kept or dropped WHOLE** (2026-11-07): its parts share one verdict, taken at
  the mean of their mesh centroids, so the window's edge no longer cuts a
  modelled cathedral in half. The reason for the window: a height field covers a
  window and clamps its edge heights outward beyond it, so a building outside
  would stand on made-up ground. RangeError for a `withinM` that is not a
  positive number.
  - **Buildings outside `withinM` are still planned**, then dropped. This is
    deliberate: their walls are the shared walls and the neighbourhood of
    the buildings just inside, so planning only the kept ones would change
    the roofs at the window's edge. The cost is the planning of buildings
    that are never drawn (most of it the invented roofs), which a
    consumer avoids with a smaller fetch, not a smaller `withinM`.
- `buildCity(features, ground, { skip })`, a predicate over feature keys,
  leaves out what another build of the same city draws, so a map can be built
  one cell at a time from downloads that overlap (a cell skips every key an
  earlier cell holds).
  - **Skipped means not drawn, not unknown.** The builders still read every
    feature, because a drawn one depends on its surroundings: an invented roof
    on the neighbourhood, a crossing's height on the road below it, a wall's
    gaps on its gates, the tower tone on the building's tallest volume. Only
    the results are filtered, where `withinM` filters them: volumes, barriers,
    trees, road ribbons, pedestrian areas, zebra crossings and furniture.
    Every count describes what is drawn.
  - **By the item's own key.** A `building:part` whose outline is skipped is
    drawn, since the cell that holds the outline may not hold the part. A
    crossing goes by its own way or node, not by the road it lies on.
  - `knownVolumes` are all volumes within `withinM`, skipped ones included;
    without `skip` the same array as `volumes`. `knownBarriers` are the same
    for `barriers`: a wall can be mapped as a building.
  - The ground tint ignores it: it covers the whole `window`. A map built cell
    by cell paints it apart, with `buildCityGroundTint` below.
  - It saves little time, since everything is still planned and built; what it
    saves is drawing and sending a thing twice.
  - **What the cells together differ in from one build**, all at the edge of
    the box of the cell that draws the thing, where its surroundings were not
    in the download: an invented height or roof within the neighbourhood's
    reach of it (`priorRadiusM`, plus the buildings' size); an outline drawn
    in addition when the parts that fill it lie beyond; a barrier drawn
    without the gap of a gate beyond; a crossing or square at another height
    when the road beyond is not known (a square built apart, from the roads
    of all downloads and with `skip` true for the rest, is right); a tram's
    rails on the ground when their street is not known; the wall tone of a podium whose tower
    lies beyond, since the tower rule reads the tallest volume it knows. Nothing is missing and nothing is drawn
    twice, provided every cell uses one `window`.
- `buildCity(features, ground, { keptBuildings })`, a `KeptBuildings` the caller
  makes, takes the buildings of an earlier build instead of building them, or
  keeps this build's for the next one. They are half of a dense cell's build and
  hang on no bridge, so a cell that is built again for its bridges saves them.
  - **It checks nothing.** The buildings among the features, the ground's heights,
    `inventedRoofs` and the colours must be the same; take a new one when one of
    them differs. `skip`, the bridges, the roads and all else may differ.
  - It never shows: the city equals a build without it. What is drawn is copied
    out of the kept meshes, so a caller may transfer its buffers.
  - The volumes and their meshes of a dense old town cell take about 60 MB for as
    long as the caller holds it.
- `buildCityGroundTint(features, { frame }, { window, colours?, looks?, parcels?, builtUpGround? })
→ GroundTint` - the `groundTint` of a `buildCity` with the same features, frame
  and options, without building the city. For a map built one cell at a time:
  its ground is one picture over all cells, and building a city again for it
  would cost what the cells save. The same RangeErrors for the colours and a
  missing window.
- `buildCity(features, ground, { roads: true })` also returns `roads`: the
  `buildRoads` ribbons (draped per vertex on the ground; tunnels, covered
  ways and highway areas left out; paths included) within the window, merged
  per chunk with a colour per vertex (`roadColour`: class and surface), and
  `roadCount`. Without it `roads` is empty and `roadCount` 0: a consumer
  that draws no roads builds none; `null` reads as `false` (it once threw a
  TypeError). OsmDemo chunked and coloured them inline in its worker until
  2026-10-11.
- `roads` may instead be a `CityRoadOptions` object, `{ rankStepM?,
mitreLimit? }`:
  roads are built, with `buildRoads`'s look options passed through, so an
  audit or a before/after page can switch the class lift off (`rankStepM:
0`) or bevel every turn (`mitreLimit: 1`). `{}` and `true` take the
  builder's defaults; only those keys are passed on, and an invalid value
  throws the builder's `RangeError`.
- `roads: { glow: true }` also gives each road vertex its glow at night
  (`streetGlow` of its road, its street's for a pavement, for a zebra that of
  the darkest road it lies on and 0 on none, 0 for bridges' own surfaces, tunnel mouths and tracks) as the chunks' `glow`; off by default.
- With roads on, the zebra crossings (`road-markings.ts`) and the mapped
  pedestrian areas (`pedestrian-areas.ts`) are built too, filtered by the
  same window, and merged into the road chunks (areas in `roadColour`,
  stripes in the scheme's `markings`); `zebraStripeCount` and
  `pedestrianAreaCount` count them. `roads: { markings: false }` switches
  both off and reproduces the roads before them byte for byte (the colour
  identity test pins that path). Lifts follow `rankStepM`: paint above the
  top rank, areas one step under the paths. The defaults themselves are not on the
  package entry: `roads.ts.md`.
- With roads on, the railway tracks (`rail-tracks.ts`) are merged into the same
  chunks, so they cost no draw call: the bed in the scheme's `trackBed`, the
  rails in `trackRail`, counted in `trackCount`; `waterPillars` says where the
  pillars of its bridges stand in open water. `roads: { tracks: false }`
  leaves them out; the colour identity test and the road counts use that.
- On a sampled ground, paint and areas take their height from the roads
  (`road-surface.ts`), not from the ground under their own vertices: the
  paint the highest road ground under it, an area the lower of the ground
  and the lowest road ground. A ribbon is a chord between its own vertices,
  so on curved ground the raw ground parted from it by metres (the paint
  under the road, a square over a road crossing it). Off every road both
  take the ground. Flat ground skips the index: the two agree there. Zebras ask
  the roads on land first, so one under a bridge stays on its road.
- **Bridges**: `buildCity` settles their decks once
  ([`withBridgeDecks`](bridge-decks.ts.md)) and gives every builder the same
  ground. A `ground` that has `heightFor` already is taken as it is.
  - Over a sampled ground each bridge gets its closed surface in the road
    chunks: the parts its ways bring
    ([`bridge-surfaces.ts`](bridge-surfaces.ts.md)) and its mapped outline, in
    the colour of a road without a class, with an underside. The outline lies
    20 cm and the parts 10 cm under the ways.
  - A way on land that a bridge's end raises stands on walls in the same colour
    ([`bridge-ramps.ts`](bridge-ramps.ts.md)). It counts as land: a surface
    stays open over it.
  - A high bridge stands on invented pillars, in the same colour and meshes
    ([`bridge-pillars.ts`](bridge-pillars.ts.md)).
  - **Open over a way it has no headroom for** (2 m). That is mostly a path:
    over streets and tracks a bridge is lifted
    ([`bridge-clearance.ts`](bridge-clearance.ts.md)). Of what the surfaces have under them at ten places,
    between none and nine tenths is such a street. A caller that
    builds cell by cell hands in the streets and tracks of the others (`streets`).
    A road or track opens nothing where it leads onto the bridge or runs from one of its
    ways to the next, nor one that lies over
    the surface, as a road along the bank does at the bridge's end.
  - At 1.5, 2, 2.5 and 4 m of headroom 8, 13, 15 and 19 % of the surfaces in
    Cologne open, and 1, 2, 2 and 7 % in Prague. 2 m is what a person needs, and
    from 2.5 m on a quay path cut the Hohenzollern Bridge at its east bank.
- **Tunnels**: over a sampled ground a gate or a dark ramp marks where a road or
  track goes under, in the road chunks
  ([`tunnel-mouths.ts`](tunnel-mouths.ts.md)).
- With a scheme that reads house colours, an invented sloped roof takes the kind of
  tone most mapped roofs nearby have
  ([`roof-colours-nearby.ts`](roof-colours-nearby.ts.md)).
- A building without colour tags takes the warm palette of
  `building-palette.ts`, picked from the building's key (a part: its outline's), the roof from the clay and
  slate tones when the ladder DREW a sloped roof and the greys when it drew
  a flat lid (`BuildingVolume.roofMethods`: "flat" or "prism", also for a
  pitched tag the ladder could not build). Each building also passes
  its height to the palette's tower rule: the tallest `totalHeightM` among the
  volumes sharing its key (a part: its outline's), so a podium and its tower
  stay one colour.
- No other error modes: a feature that cannot be built is skipped, as in
  every builder, and a building whose build throws is counted in
  `fallbackBuildings` instead of failing the city.

## Invariants & assumptions

- **Colour tags win over the seeded palette** (the part's,
  then the outline's), `building:material` is not read, and every volume's
  roof block gets a roof colour, tagged or seeded.
- **A `building:part` is coloured by its own `building:colour` first, and
  by its parent's when it has none**, so a mapped copper spire is copper and an
  untagged cathedral is still one colour. A part without its parent in the set
  keeps its own. **With `houseColours`** a building that has pieces without a
  colour gives them its own, else that of the outline it is nested in, else the one
  that half or more of its coloured pieces share, from two coloured pieces on
  (`buildingColourTags`). Among the buildings with some coloured and some plain
  pieces in 8 city centres (London, New York, Prague, Venice, Cologne, Berlin,
  Vienna, Paris: 172) this answers 123; from one piece on 163, from three on 98. **Roofs take `roof:colour`** (the part's, then the parent's)
  through `chunkMeshes`'s `roofOf`, on each volume's `roofVertexRanges` (the
  roof block, not the upward faces). A barrier has no roof block.
- **A barrier takes `barrierColour`**, its kind's muted colour, a tagged
  material's, and a tagged colour mixed in at half.
- **Building chunk colours are linear, road chunk colours raw**:
  three.js shades in linear light, and the chosen labs
  built building and barrier colours through `THREE.Color` while O3 drew
  roads raw. The conversion wraps the whole `chunkMeshes` call, so roof
  colours are converted with the walls. The AR shell reads the vertex colour inside its own
  shader, so the conversion also moves its cyan mix slightly.
- **The shell phase is stable across rebuilds** (`shellRandFor`, from each
  feature's first vertex), so the AR shell does not re-randomise when a tile
  loads.
- Heights come from `ground.groundHeightM` exactly as the builders read it;
  with an absolute field (`absoluteDatumFor`) they are heights above the
  ellipsoid, with a relative one above the window's centre.

## Examples

```ts
const frame = enuFrameAt(origin);
const city = buildCity(features, cityGround(frame, heightfieldFrom(data)));
for (const chunk of city.buildings) draw(chunk);
```

## Tests

`buildings.isolation.test.ts` - `fallbackBuildings`, a skipped building not
counted.

`city-parts.property.test.ts` - generated cities in overlapping boxes, built
box by box with `skip` and compared with one build over everything: nothing
missing, nothing twice, every difference at a box's edge as listed above; and
one fixed example of each difference, so the bounds are not vacuous.

`city.test.ts` also pins `keptBuildings`: the same city as without it, also when a
wall, a road and `skip` changed, and the houses built once. A kept failure is
counted by each build's own `skip` (`buildings.isolation.test.ts`).

`city.test.ts` also pins `buildCityGroundTint` to `buildCity`'s own tint, for
each way to name the colours, and its refusals.

`city.test.ts` - volumes, barriers and trees built; street furniture of
every kind by default, only the kinds asked for, none for `[]`, within
`withinM`, and the rest of the city unchanged by it; an untagged part coloured
exactly as its parent (and differently under another parent), in linear light;
a barrier coloured by its kind; a mid-grey `roof:colour` reaching the roof
vertices in linear light; a part's own colour and the roof colours in
`s3db-parts.test.ts`; the ground under every
building; the shell phase stable and in [0, 1); empty in, empty out;
`skip`: a skipped key in no buffer, count or list, the same city when nothing
is skipped, a part of a skipped outline drawn and coloured as its building, a
crossing on the surface of a skipped road, the tower tone from a skipped
volume, `knownVolumes` and `knownBarriers` within `withinM`;
`cityGround` flat without a field and reading the field at the position's ENU
metres; `withinM` dropping what lies outside, keeping all without it, keeping a
building's parts together (`s3db-parts.test.ts`), and
refusing a non-positive window; the build refused without a window; roads only when asked (`null` as `false`), zebras and pedestrian areas on
with the roads and off with `markings: false` (and the O3 scene counts in
`site-roads.test.ts`), paint over and a square under the road on a curved
ground stub, the tracks in the road chunks, off with `tracks: false` and
skipped by key, the roads and paths
coloured by class and surface and never a tunnel, draped on the ground, kept
within the window; the seeded palette by default (walls and flat or pitched
roofs from the key, a pitched tag drawn as a prism in a flat grey, a part
from its outline, material ignored), and Heidelberg's
corpus extract (every untagged pitched roof takes its palette tone on its own
roof vertices: 150 pitched volumes, 81 roof-coloured, 69 seeded, 3 of them
drawn as flat lids and so grey; no stray
colour anywhere). OsmDemo's worker tests and browser suite cover the same assembly in
use.

## Colour schemes

- `CityOptions.colours?: CityColourScheme` (`colour-scheme.ts`): absent,
  `DEFAULT_CITY_COLOUR_SCHEME`; present, validated at this boundary
  (`RangeError` for a malformed scheme) and passed to the palette, road,
  barrier and tree colour functions.
- **The identity guard**: `colour-identity.test.ts` holds the colour buffers
  and tree colours of twelve fixture sites, with no
  scheme and with the default passed explicitly, to golden digests recorded
  at 7f1d01edd before schemes existed (Reuss, added later, was digested from
  that commit's source too). The Globe, the Tour Editor and the labs build
  without a scheme, so this is what holds them unchanged.
- `CityOptions.groundTint?: boolean` (default false): `City.groundTint` is
  the land use painted over `window` (`ground-tint.ts`) in the scheme's
  `landUse` colours over its `ground`, its farmland by parcel in its
  `fieldTones` and `fieldBoundary`, its meadows in its `meadowTones`
  (`tintLook` passes the same five fields for each look). Absent unless asked, so the Globe and
  the Tour Editor (no tint) build no raster. Tested in `ground-tint.test.ts`
  ("buildCity's ground tint").
- `CityOptions.builtUpGround?: boolean` (default false): passed to
  `buildGroundTint` when given; read only with `groundTint: true`. OsmDemo
  asks for it in its painted scheme.
- `CityOptions.parcels?: boolean` (default true): passed to `buildGroundTint`
  as its `parcels` when given, so `false` paints the plain class tint (no
  parcel, meadow tone or boundary byte), the raster `buildGroundTint`
  paints with `parcels: false`. Read only with `groundTint: true`. OsmDemo
  passes false until its painted look ships. Tested in `ground-tint.test.ts`
  ("passes parcels through to the tint, on by default").
- `CityOptions.inventedRoofs?: boolean` (default true): passed to
  `buildBuildings`, so every building the map says nothing about takes an
  invented roof or lid ([`invented-roofs.ts`](invented-roofs.ts.md)). An
  invented roof is drawn by the skeleton, so `drawsPitchedRoof` colours it from
  the pitched tones; a lid takes a flat tone. The colour identity test passes
  `false`: an invented roof is new geometry and moves the buildings digest by
  construction. Tested in `city.test.ts` (Heidelberg: pitched tones or the
  tagged `roof:colour` on every invented roof, and the AR shell attributes one
  value per vertex) and `site-invented-roofs.test.ts`.

## Height and material aware walls (city look exploration 2026-11-15, direction B)

- The tower rule of `building-palette.ts` needs the height, which only this
  file knows: the tallest volume per building key (`totalHeightM`). That
  height is tagged, derived from `building:levels`, guessed (6 m plus the
  roof, raised by `min_height` or by `roof:height` / `roof:levels`,
  `resolveRoofHeightM`), or, with invented roofs on, invented: a refused
  lid takes a seeded height from its neighbours' quartiles
  (`refusedHeightM` in `roofscape-rules.ts`), and that neighbourhood prior
  can reach tower heights (often 40 m or more in Midtown).
- Near a tile window's edge the neighbourhood behind that prior changes
  between rebuilds, so an invented building's tower status (and so its wall
  list) can flip from one rebuild to the next.
- The default scheme has the rule off (`towerFromM` infinite), so the
  identity digests are unchanged.
- Tested in `city.test.ts` ("the tower rule": a tall and a low house, a
  height from levels, a podium and tower of one outline sharing the tower
  list).

## Looks: several schemes in one build

- **`CityOptions.looks`**: up to `MAX_CITY_LOOKS` (4) colour schemes baked in one build. The geometry (buildings, roads, trees, the tint raster) is built once; per look only the colour picks repeat (`seededBuildingColours`, `barrierColour`, `roadColour`, the markings colour, the tree palettes, the land-use palette).
  - Out: `MeshChunk.lookColours` on every building and road chunk, `lookColours` on every tree, `GroundTint.lookPalettes` over the one `classes` raster.
  - Look 0 is what `colors`, `colour` and `palette` are painted in. `colours`, when given too, must be the same object as `looks[0]` (identity, not deep equality: a caller across a worker boundary passes `looks` alone).
  - RangeError, before any geometry is built: not an array, empty, more than 4 ("at most 4"), a malformed look (`looks[i]: ...`), or `colours` other than `looks[0]`.
  - Scheme NAMES are not this module's concern: it takes scheme objects; names resolve in the OSM demo (`colour-schemes.ts`).
- **Why at most 4**: a renderer mixes the looks with one vec4 of weights and one colour attribute per look; WebGL 2 guarantees only 16 vertex attributes, and 4 keeps a tree instance at four colours (`MAX_CITY_LOOKS` in `colour-scheme.ts`).
- **The equality it promises**: for every look k, the looks build's look-k colours equal a fixed build with `colours: looks[k]`, vertex for vertex, instance for instance, palette entry for palette entry, over one class raster (`city-looks.property.test.ts`: 12 fixture sites, invented roofs on at Cologne, a non-default first look, and a fast-check property of 1-4 random looks). Validation: `city-looks.test.ts`.
- **Cost** (`city-looks.bench.ts`, interleaved medians on a desktop shared with other jobs, the full demo pass: roads, tint, invented roofs (the times below were measured with the invented woods still in the city build); looks 1-3 are the property test's rule looks, so tower roofs, material tags and wall jitter all run per look):
  - Cologne cathedral: about 240-430 ms in one scheme (the machine's load moved the baseline that much between the two runs of 2026-11-19); four looks +10.6 %, -0.2 %.
  - Heidelberg old town: about 300-360 ms in one scheme; four looks +18.5 %, +7.5 %.
  - Run-to-run noise on this machine is about 10 % and the first run was taken under heavy load, so the cost reads as below that noise in three of four readings and +18.5 % in the loaded one: not a second build (+100 %). An earlier sequential tinybench run read +59 % at Cologne and did not repeat once the cases were interleaved, which is why the bench interleaves. A quiet machine would narrow the range.

## The roofs of a flat town

- A scheme with `flatTownRoofs` gets those tones on every roof without a
  mapped colour, where the buildings of the build together read as a
  flat-roofed or tall town (`townRoofsReadFlat`).
- One answer per build, not per building: a city is built in pieces, so two
  pieces of a town whose tags stand near the threshold can differ along their
  common edge.
- Only a build in which some scheme has the list counts; every other build
  pays nothing.
- Tests: `city-town-roofs.test.ts`.
