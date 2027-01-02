# Changelog

## [Unreleased]

### Added

- **Birds** (`mesh`, `three`): gulls and terns over water, ducks and swans on it, pigeons that
  fly up from squares, herons on banks, by the climate. `buildCityDetails` places them for
  `extras: ["birds"]`, and `LifeView` moves them, with frames only while they are in view.
- **One list of the extra details of a city** (`mesh`): `CITY_EXTRAS` names each with its
  default, `chooseCityExtras` reads a link's `with` and `without`, and `buildCity` and
  `buildCityDetails` take the result as `extras`.
- **Traffic** (`mesh`, `three`), the extra `cars`: cars, vans, lorries, buses and cyclists
  that drive in the lanes of the map, on the side of the road the place keeps to, stop at
  red lights, at crossings and for each other, and cars that stand at the kerb.
  `buildCityTraffic` makes the lanes and the parked cars in a worker, `createTrafficLayer`
  drives and draws them in three calls, with lamps at night. What is usual in a part of the
  world decides the kinds and paints. Every wheel stands on the drawn road, also on slopes
  and bridges.
- **Many copies of small models near the camera** (`mesh`, `three`): `NearModelBuilder`
  packs the models and their places in a worker, `createNearModelLayer` draws them in a few
  calls, with a limit for each kind and no popping.

### Changed

- **Gravestones are an extra** (`mesh`). **Breaking:** `buildCityDetails` builds them for
  `extras: ["graves"]`; its option `graves`, on by default, is gone.
- **The shipped rule table is the published sheet of 2026-12-31** (`rules`), used
  when the sheet cannot be fetched. Fences, hedges, kerbs, bollards and retaining
  walls no longer take `walkable` to 0 but to a tenth, walls to a hundredth, so a footway beside a fence or a kerb
  stays walkable. `wheelchair=yes`, `bicycle=yes` and `natural=coastline` count 1
  everywhere, `highway=steps` counts 5 for `walkable`, and `lanes`,
  `leisure=garden`, `landuse=meadow` and `area:highway=pedestrian` changed too.
  **Scores without a network change,** and with them areas and places.
- **Better ground comes up more often** (`allocate`): a spot starts from a good
  cell by the root of its rating, where every good cell had the same chance.
  **Places move once** with this version, and stored spots are out of date.
  **Breaking** for code that reads `SpotsAnswer`: an answer that is not known also
  has `unknownHouses`.
- **Benches look at what there is to see** (`mesh`): with no `direction` mapped, a bench
  turns its back to a wall it stands against, faces a fountain within 12 m or open
  water within 10 m, is not pulled by a path behind a wall, and does not turn its back on a statue
  within 5 m. It sees water over a barrier of 1.2 m or less, and through under an
  open roof. Against 8,120 mapped directions it is right for 74 % instead of 68 %.
  What it does at barriers and open roofs was checked on a second sample (8,032
  benches, 82 cities), where the total stayed at about 73 %.
- **A bin stands beside its bench** (`mesh`): one mapped before it or behind it is moved to
  its side, 3 m at most, and `guessed` of a `FurniturePlacement` then names
  `"position"`. **Breaking** for code that switches over every `FurnitureGuess`.
  `LAYOUT_REACH_M` says how far around an object the map decides about it.
- **A scored area is drawn from its hexagon tiles** (`mesh`, `three`):
  `buildAreaTiles` gives the tiles with each point's distance to the area's and
  the tile's edge, and `areaObject` draws them as an outline with the tiles faint
  inside. **Breaking:** `buildRegionSlabs` and its types, the filled sheet of an
  outline, are gone.
- **The top of a wall follows the ground** (`mesh`), along each segment and for a
  wall mapped by its outline. That one is filled and no longer among
  `buildBuildings`' volumes when it is tagged as a building too: a city wall up a
  hill was drawn as a level block 86 m tall.
- **A castle wall is as large as a city wall** (`mesh`, `nav`): `barrier=wall` with
  `wall=castle_wall` and no measures of its own is 6 m high and 1.2 m thick, drawn
  and in the way of a walker. It was 2 m high and 0.4 m thick, as a garden wall.
- **`City.knownBarriers`** (`mesh`): the barriers with those that `skip` leaves out,
  like `knownVolumes`. A caller that builds cell by cell finds in it the walls that
  another cell draws. **Breaking** for code that makes a `City` itself.
- **The end of a bridge is level from side to side** (`mesh`): a tram no longer
  ends up to 1.3 m over the carriageway it lies in, which made the bridge's
  surface stand up there as a spike.
- **Sports grounds in the colour of their surface** (`mesh`): artificial grass is
  green, running tracks and clay courts take the new red class `clay`, bare earth
  is `sand`, and a track mapped as a line is a band and no longer fills its lawn.
  **Breaking:** a colour scheme that is not spread from the default must name
  `town` and `clay` in `landUse`, and every tint palette is two entries longer.
- **`enuFrameAt` measures in the ellipsoid's own metres** (`mesh`): both scales
  are the WGS84 metres per degree at the origin, as in `gps-plus-slam-js` 1.32.0
  and later. Use the two together: with an earlier version of that library a
  building and the phone's position differ by up to 0.7 %. **Breaking:** the
  fixed `ENU_METRES_PER_DEG_LAT` and `ENU_METRES_PER_DEG_LNG_EQUATOR` are now
  `NOMINAL_METRES_PER_DEG_LAT` and `NOMINAL_METRES_PER_DEG_LNG_EQUATOR`, for
  grids and tile searches only. Invented trees in woods keep their places. A few
  houses without a mapped height are drawn up to about 4 m higher or lower than
  before.
- **`forestTileTransform` also returns `yScale`** (`mesh`), since the northern
  scale of a frame depends on its latitude too.

- **Mapped building colours can be read as house colours** (`mesh`): a colour
  scheme with `houseColours: true` paints `blue` as a dusty tile blue and `red` as
  brick, knows about 25 more colour words, and calms loud numbers without turning
  their hue. There a roof without a colour takes the tones of its `roof:material`,
  and a piece of a building without a colour that of its building. The default scheme takes them as written, as before. **Breaking:** a
  scheme that is not spread from the default must name the new field.
- **Buildings are no longer coloured by their type** (`mesh`). **Breaking:**
  `CityOptions.palette` is gone, with `buildingColour`, `allBuildingColours`,
  `DEFAULT_BUILDING_RGB` and the type `BuildingPalette`. The seeded palette was the
  default already.
- **Houses of 14 to 30 m get a pitched roof where the town has them** (`mesh`):
  with no roof mapped they all ended in a flat lid. Now the mapped roofs around
  decide, within 200 m or, when there are too few, 600 m
  (`RoofscapeParams.tallLimitM`, `wideRadiusM`). New York and Barcelona stay flat.
- **A house with floors in its roof (`roof:levels`) and no `roof:shape` gets a sloped
  roof** (`mesh`), whatever stands around it: it was drawn flat. Its floors set the
  height of the roof.
- **Invented roofs take the colour of the mapped roofs nearby** (`mesh`), for a scheme
  with `houseColours`: clay, slate or grey, where at least 5 roofs name one.
- **The ground is level under open water** (`city`): `loadCityData` delivers its
  heights without the humps that bridges leave in rivers. A caller with its own
  grid uses `createLevelWater` and `levelledByAmong` (`mesh`), and names the map cells
  it has: the sea is levelled only inside them.
- **The open sea is painted as water** (`mesh`): `buildGroundTint` reads the
  coast line. Areas below the ground no longer paint it; a negative `layer` alone
  puts no area there but a car park.
- **Open water with a negative `layer` is at the surface** (`model`), unless a
  tunnel, a cover or a cellar lies over it. Ratings of such water become 0.
- **A fountain mapped as an area is a barrier** (`mesh`, `nav`): a stone rim of 0.6 m
  with water in it, drawn and in the way of a walker, who went through it before. A
  splash pad is none.
- **A wall below the ground is no barrier** (`mesh`, `nav`): one with a negative
  `level` or `layer`, or `location=underground`, is neither drawn nor in the way.
- **A retaining wall without a height reaches the ground it holds up** (`mesh`), and
  leaves the tunnels in it open.
- **Benches, bins, boards and statues face something** (`mesh`) where the map gives no
  `direction`: the nearest path within 10 m, or away from a building; a machine or a
  board at a wall looks away from it. They were turned at random.
- **Markers and street furniture below the ground are left out** (`mesh`).
- **The fountain model stands on the ground at real size** (`three`), not on a pole.
  **A placed model takes its colour from its vertices**, no longer from its material.
- **A bridge keeps 4.5 m of air over a street or track** (`mesh`) and comes down
  on both sides by the slope of its way. A caller that builds cell by cell hands
  the streets of the other cells to `withBridgeDecks` too.

- **A `width` no such way can have counts as none** (`mesh`): above 60 m for a road,
  30 m for a path and 100 m for steps and pedestrian streets, `roadWidthM` answers with
  the usual width. A mistyped footpath of 3000 m was drawn that wide.
- **A forest tile's reply names `provisional`** (`mesh`, `three`): it has invented trees
  in a park or cemetery that reaches into a map cell still to come. `createForestLayer`
  asks for it again after new data, so the trees go when mapped ones arrive, also
  when a reply made before that data comes after it.
  **Breaking:** a `ForestClient` of your own must deliver the field.

### Added

- **Nothing in houses** (`houses`, new entry point `osm-h3/houses`):
  `createHouseMap` says for a small cell whether it lies outside, in a house, or
  in a house whose area may be used, and names the map tiles it waits for. An
  area may be used when 70 % of its ground lie in one building. `findSpots`
  (`allocate`) and the geo-event search (`places`) take it as `houses` and use
  such an area only where nothing fits outside. Neither the middle of a ground
  nor the point of its place is in a house. Left out, nothing changes. With them
  the geo-event search has no event for a tile while a house or the heat of ground
  it looks at is not known yet, so a device waits instead of taking the next best
  place. The heat still follows from the map tiles that are held: an area that
  surrounds a tile's whole box is known only with a tile farther out.
- **`newGeoEventSteps`** (`places`): `newGeoEventFor` in steps, so that a worker can
  answer other messages between two batches.
- **`repackBeforeRender(scene)`** and `repackInstancesFor(root, camera)`
  (`three`): sort the trunk-form trees and the street furniture before three
  uploads their buffers. Without it a rebuild shows in the second frame, and a
  page that draws on demand can rest on a picture without trees or lamps.
- **What is lit at night** (`mesh`): `streetGlow(tags)` says how strongly a road
  glows by its class, `buildStreetLights` gives points of light at the mapped
  lamps and at regular steps along lit roads without any, `joinStreetLights`
  puts those of several cells together, mapped lamps before invented ones, and
  `roads: { glow: true }` gives each road vertex its glow (`MeshChunk.glow`,
  drawn as the attribute `ROAD_GLOW_ATTRIBUTE` of `three`). Off by default.
- **Details near the camera** (`mesh`): `buildCityDetails` returns one mesh with the
  lines, goals and nets of football, tennis and basketball grounds, steps on mapped
  stairs, wooden decks for jetties (also those mapped as a line) and, when asked, lane
  and stop lines, sorted into blocks so that a page draws only what is close; and rows
  of plain gravestones for one instanced draw.
- **Trees for parks and cemeteries without any** (`mesh`): the forest tile options
  `parkTrees` and `cemeteryTrees`, off by default.
- **Paved ground in dense towns** (`mesh`): `BuildGroundTintOptions.denseTown` (and
  `CityOptions.denseTown`) paints the ground between closed city blocks as the new
  class `town`, and `roads: { pavements: true }` lays a paved band along city
  streets, as wide as the gap to the mapped footpath. Both are off by default.
- **The open water as an exact mesh** (`mesh`): `buildWaterSurface` joins rivers,
  lakes, ponds, the sea beside a coast and the water in fountains' basins to one
  surface on the levelled ground. Its corners know the size of the water's waves, how
  far the bank is and how much foam lies there, the current of the mapped rivers and
  the wakes of the bridges' pillars (`City.waterPillars`). `fountainJets` says where jets rise and which
  of them (`shown`) go or come with the models of fountains mapped as points. With
  `BuildGroundTintOptions.shore` the ground paint marks the water's edge, and
  `AppliedGroundTint.setShore` (`three`) draws it as land near the camera, under
  the exact edge; its program then names the water beyond (`groundFarWater`) for a
  patch that lets it mirror the sky.
- **Tunnels have mouths** (`mesh`): a gate with a dark opening where a road or
  track goes into a slope or under a house, a dark ramp on flat ground where no
  street or track lies over it.
- **`modelGeometry` and `modelMaterial`** (`three`): the merged geometry of a model
  with its colours in the vertices, and the one material that draws them all.
- **High bridges stand on pillars** (`mesh`): invented ones about every 30 m, in
  the chunks of the roads, never on a street, a track or in a house. In open water
  only on mapped piers, under a beam bridge or a viaduct, or where the way over it is
  at most 60 m.
- **Railway tracks are drawn** (`mesh`): `buildCity` with roads also draws the
  tracks in use above the ground, a ballast bed with two rails, a tram's rails
  in the street, in the chunks of the roads. `roads: { tracks: false }` leaves
  them out, `City.trackCount` counts them. A colour scheme must name two more
  colours, `trackBed` and `trackRail`. A `funicular`, `monorail` or `preserved`
  railway on a bridge now has a straight deck too, like the other kinds.
- **`metresPerDegreeAt(latDeg)`** (`spatial`, also as
  `osm-h3/spatial/metres-per-degree`): metres per degree of latitude and of
  longitude on the WGS84 ellipsoid.

- **A bridge has one closed surface under all its ways** (`mesh`): between its
  lanes, tracks and footways one looked down on the river. Ways side by side
  now share a height, and the ground between them is filled where the gap is at
  most 6 m; a mapped outline (`man_made=bridge`) is drawn at the height of its
  ways and is no plate (`isPlateArea`) any more. Two outlines with a gap between
  them stay two bridges. `buildCity` draws both with
  the roads, over a sampled ground; `withBridgeDecks` also gives `surfaceFor`.
  `streetsOf`, `streetsBeyond` and `CityOptions.streets` keep a low bridge open
  over a street of another cell.

### Fixed

- **A map tile that comes late rates all of its ground anew** (`score`):
  `AffordanceIndex.acceptTile` also drops the tile's own chunks that lie outside
  its box, about 0.7 % of them. One that was drawn before the tile came stayed
  empty.
- **Walls and roofs no longer flicker where two buildings share a face** (`mesh`):
  the face is drawn once, by the more special of the two. A building part that
  starts higher up, on another part, is raised with the slope of the ground, as its
  roof was; it hung down over the wall of the part below it.
- **A map cell with a very large water area is drawn** (`mesh`): a river mouth of
  hundreds of kilometres made the whole cell fail.
- **The Eiffel Tower is no solid pyramid any more** (`mesh`): a building outline
  gives way to its parts when it says `building:part=no`, or when they cover 70 %
  of it and end at its height; until now only at 90 %. A `building:part` with
  `wall=no` is drawn as a plate, without walls.
- **A roof on posts is open** (`mesh`): `building=roof` and `building=carport` were
  solid blocks down to the ground. They are a thin roof on slim posts now, unless
  they say where they start.
- **A dome without a mapped height is a half ball** (`mesh`), as high as half its
  width, under the same top. It was 5 m high whatever its width: a flat lid on a wide
  one.
- **A skillion roof stands on walls** (`mesh`): the walls ended at the eaves on
  every side, so the high side under the slope was open.
- **A bridge runs straight from bank to bank** (`mesh`): its roads, walls,
  plate and lamps lay on the river under it. A bridge now starts at the
  ground where it leaves the land, or higher where the ways there prove the
  ground too low, and runs straight in between, never under the ground. `buildCity` does it itself; `withBridgeDecks`, `waysAtBridges` and
  `bridgeWaysBeyond` serve callers that build cell by cell. No pier, arch or
  clearance is invented. Roads that are no part of a bridge do not change, but
  for those right behind its ends.
- **Tracks and roads leave a bridge no steeper than they can be** (`mesh`): the
  height model smooths embankments away, so a track fell by metres behind its
  bridge. The ways near a bridge's end hold it and the ways behind it up by the
  slope of their kind, and raised ways stand on walls: `wallsFor` beside
  `heightFor` and `surfaceFor`. `waysAtBridges` also gives the ways that can
  rise, and `bridgeWaysBeyond(cells)(atOwn, isKnown)` takes what else the cell
  has, to find a bridge of another cell that raises one of its ways.
- **`metresToDegrees` never gives too small a margin** (`spatial`): its latitude
  was up to 0.7 % short, and is now up to 1 % generous.
- **A tile asked for again right after its last caller left is fetched anew**
  (`source`): `InFlightRequests.join` handed out a request every caller had
  just cancelled, so the new caller ended at once with that abort, and a
  height tile seconds from landing was lost for that try. When the cancelled
  request settled it also released the key of its successor.
- **Heights that arrive after the first answer's limit are used**
  (`elevation`): `TerrainField.replacePosts` fills posts of the current window
  that hold nothing, or only the mean of an answer with a gap. It refused
  them, so a place where no source had answered in time, or only in part,
  stayed without measured heights although they came later.
- **`TerrainField.meanFilledCount` counts the current window only**
  (`elevation`): it counted every held post, also at places that were left, so
  it could not say whether the ground in use has a gap.
- **A tower is no longer drawn as its top alone** (`mesh`): a raised
  `building:part` that nothing holds up is lengthened down to the roof under
  it or to the ground, and `solidBuildingFootprints` treats it the same way.
  Bridges, roofs, balconies and other gaps the map means stay open. A roof part
  between two houses without a height does not hold up the top it lies on.
- **An edit of the rule sheet shows on the next load** (`rules`):
  `loadRuleTable` used a stored table for 100 minutes without asking the sheet,
  and refused a table in which a third of the rules or a category had changed,
  then on every later load again. Every load now asks the sheet, and a valid
  table is always used. A vanished category, a large change and rows left out
  are named in a warning. **Breaking:** `checkDrift`, `DEFAULT_TTL_MS`,
  `DEFAULT_MAX_RULE_DRIFT` and the options `ttlMs` and `maxRuleDrift` are gone.
- **A category may have a name of any length** (`rules`): over 20 characters it
  was no category, over 40 the whole table was refused. A page that is not the
  sheet is now told by its missing `id` column.
- **A rule table cell with a decimal comma counts** (`rules`): `0,7` was
  dropped as "no rule" and now reads as 0.7. In the bundled table this gives
  `landuse=quarry` its factor 0.7, so scores on quarries go down.
- **A line covers exactly the cells it crosses**: `coverCells` left out about
  a fifth of the cells along a road and took neighbours the road never
  touches. Scores along roads change accordingly; the rule table does not.
- **A very long line along a meridian or a parallel is refused like any other
  oversize feature**: `buildFeatureIndex` without `restrictTo` took it for
  nothing and covered all of it.

- **A tile from the tile host is no longer cut while its bytes still come**
  (`source`): `StaticTileSource` gave up on every download after 45 s, also on
  one that was nearly there. It now gives up after 20 s in which nothing
  arrived, however long the whole takes. **Breaking:** the option
  `requestTimeoutMs` is now `quietLimitMs`, with that meaning. A tile whose
  connection went dead is asked for once more before the public servers are,
  and once more after they failed too. In Chromium the old limit ended the load
  without asking anyone when it ran out during the body; that is gone as well.
  Of tiles that fail side by side one makes that last request and the others
  wait for it: no answer ends them all, an answer lets all of them ask at once.
  A tile that asked the host itself makes none when the public servers fail
  within 10 s.
  A stopped load always ends in an `AbortError`, whatever reason the caller
  gave.
- **A corrected wall clock no longer bends durations and waits**
  (`source`, `elevation`): the `timings` of a tile from the tile host, the
  penalties of `OverpassSlotBudget` and the pause between two OpenTopoData
  requests are counted on a monotonic clock by default. A phone set back by an
  hour kept refusing downloads for that hour.

### Changed

- **Breaking: `timings.storeMs` is removed** (`source`): the cache write runs
  after the delivery now, so it is no part of a tile's time any more. Read
  `stats.storeMs` of the `CachingSource` instead, the sum over `stats.stores`
  writes.
- **A fetched tile no longer waits for its cache write** (`source`):
  `CachingSource` returns the tile first and turns it into text and stores it
  afterwards. The new option `writeTurn` says when (default: the next task),
  and the new `WriteHold` keeps writes back while a build runs, each for 30 s
  at most; `createCityTileSource` forwards the option. Until its write has
  ended a tile is served from memory; `writesSettled()` waits for all of them.
- **A stored tile older than 30 days is refreshed** (`city`, `source`): it is
  served at once as before, and the source downloads a new one afterwards, for
  the next read. `createCityTileSource` sets the limit
  (`STORED_CELL_MAX_AGE_MS`) through the new `CachingSource` option `maxAgeMs`;
  without that option a tile still never expires. A refresh waits for
  `writeTurn`, runs at most once an hour per tile, gives way to a download that
  somebody waits for, and changes nothing when it fails; `StaticTileSource`
  does not close its host for a `speculative` request that fails at once, only
  for one that times out. An answer whose map data is older than the stored
  tile's is not kept, and a call that waited for it gets the stored tile. A
  tile dated further ahead than the limit counts as old too. New counters:
  `stats.refreshes` and `stats.refreshFailures`.
- **A tile that another tab stored during a download stays when its map data is
  newer** (`source`): `CachingSource` reads the stored tile again right before
  each write. `stats.storeMs` includes that read.
- **An aborted request frees its place at once** (`source`): the Overpass client
  gives the place back in the abort itself, so a download that a user waits for
  is raced as if no refresh had been running.
- **A refetch forced by `ensureTile`'s own `maxAgeMs` serves the old tile when
  it fails for any reason** (`source`), not only when a rate limit refused it.
  Such a delivery has the new `servedBy` value `"stale-on-error"` and counts in
  `stats.staleOnError`. With nothing stored the error is thrown as before.
- **The far trees take an app's cloud shadows** (`three`): their material has
  `userData.cloudShadow`, as the AppFramework's `CloudShadow` asks. Nothing
  changes without one.
- **Forests are planted out to 3500 m** (`three`): `FOREST_FAR_M` is 3500
  (was 2500), so a page that asks for the tiles within it loads about twice as
  many. The provider's default cache still holds them.
- **Breaking: the woods governor moves a rung index** (`three`):
  `createWoodsGovernor` takes `{ rungs }` (default 4, a `RangeError` unless
  an integer of at least 1), `WOODS_GOVERNOR.shares` is replaced by
  `WOODS_GOVERNOR.rungs`, and `state()` returns `{ rung, mode, averageMs }`
  in place of `{ share, ... }`. Its rules are unchanged; a consumer maps the
  rung to a setting (`forestRung` for the forests).
- **The package is named `osm-h3`** (was `gps-plus-slam-osm`, never
  published). Imports change from `gps-plus-slam-osm` and
  `gps-plus-slam-osm/<entry>` to `osm-h3` and `osm-h3/<entry>`; the entry
  points are unchanged. The README states that the project is not endorsed by
  or affiliated with the OpenStreetMap Foundation, and the package is released
  by `.github/workflows/publish-osm-h3.yml` on an `osm-h3@<version>` tag.
- **The built rule-table snapshot is smaller and carries nothing
  OSM-derived** (`rules`): `DEFAULT_RULE_TABLE_CSV` no longer has the
  sheet's `Description` (OpenStreetMap wiki text), `w` and `Count`
  (taginfo usage counts) columns, nor the id-less rows below the table; the
  parsed `RuleTable` is unchanged apart from its `skipped` list, which no
  longer reports those rows. The live sheet keeps every column.
- **The built JavaScript carries no source comments**; the `.d.ts` files keep
  their JSDoc, and `@__PURE__` annotations stay.

### Added

- **Places that are the same for everyone** (`allocate`, `spatial`, `score`,
  `elevation`): the new entry `osm-h3/allocate` spreads places of several kinds
  over the map from plain rules, without a server. `createH3AllocationGrid` cuts
  the map, `AffordanceIndex.settledRatings` gives ratings that no later tile
  changes and that hang neither on the order in which the map came nor on what
  else is asked for, and `createSlopeSource` says how steep the ground is. See
  "Places" in the README.
- **Old map cells can be cleaned up** (`source`):
  `CachingSource.trimStoredCells()` deletes the oldest stored cells above the
  option `maxStoredBytes` (`createCityTileSource`: 500 MB,
  `STORED_CELLS_MAX_BYTES`). It runs when the app calls it, once per source,
  deletes only entries whose key is a map cell's, and never a cell the source
  was asked for. It needs the new optional method
  `OsmBlobStore.listEntries(prefix)`; a store without it is left alone.
- **A coarse ring of heights around a height field** (`elevation`):
  `outerPoints(near, ring)` lists the points a ring needs and
  `withOuterHeights(near, ring, heights)` joins both into one grid with a
  fine middle and a coarse ring. `HeightfieldData.fine` describes that
  middle, `gridOffsets(grid)` gives the line positions of either kind of
  grid, and `Heightfield` reads the middle exactly as before. `NearSquare` is
  the part of a field's description that the two need.
- **A sight limit for instanced meshes** (`three`):
  `limitInstanceSight(mesh, eye, sightM)` has a mesh submit only the
  instances within `sightM` of the user, in its one draw, and
  `liftInstanceSight(mesh)` puts the built buffers back. For views whose far
  plane is much nearer than the city is wide, such as AR.
- **The forest tile provider and forest layer** (`mesh`, `three`):
  `createForestProvider` is a worker's forest tile queue and byte-bounded
  cache over `buildForestTile` (one tile per macrotask, none while the
  worker is busy, re-heighting on a new heightfield), with the types
  `ForestProvider`, `ForestProviderOptions`, `ForestTileReply` and
  `ForestWorld`. `createForestLayer` is the page side: which tiles to ask
  for, cancelling, re-asking after new data, and the settled state on the
  pane, with `ForestClient`, `ForestDrawer`, `ForestLayer`,
  `ForestLayerCounts`, `ForestLayerOptions`, `ForestLayerState` and
  `ForestLayerStats`.
- **`distanceMetres(from, to)`** (`spatial`): the great-circle distance in
  metres between two `LatLng` objects, from h3-js's `greatCircleDistance`.
- **The painted city palette** (`mesh`): `PAINTED_CITY_PALETTE` holds the
  painted land cover's ground-facing colours (the base, every land-use
  class, ten parcel tones, four meadow tones and the field boundary), to
  spread over a colour scheme, and `PAINTED_TONES` names its tones.
- **The forests' rung ladder** (`three`): `FOREST_RUNGS` and
  `forestRung(rung)` map the woods governor's rung to the forest renderer's
  setting, from `{ nearM: 400, farDensity: 1, share: 1 }` to
  `{ nearM: 250, farDensity: 0.25, share: 0.25 }` over four rungs, each
  step cutting at least 45 % of the trees drawn in each ring for a wood
  spread evenly around the eye, and never no forest.
- **Buildings, roads and trees can draw a mix of their looks** (`three`):
  `buildingObjects` and `roadObjects` take `{ looks }`, a shared
  `LookMix` (`createLookMix`, `setTrimWeights`): a chunk's
  `lookColours` then replace `colors` as K normalised Uint8 attributes,
  decoded in the vertex shader through `lookDecodeTexture` (the
  `LOOK_COLOUR_DECODE` table, the linear row for buildings, the raw row
  for roads) and summed by the `trimWeights` vec4, so a blend moves with
  one uniform write (`applyLookColours`). `setTreeLookWeights` mixes the
  trees' crown colours on the CPU in both tree forms, and `packInstances`
  packs `lookColours` per variant.
- **A city can be baked in several colour schemes at once** (`mesh`):
  `CityOptions.looks` takes up to `MAX_CITY_LOOKS` (4) colour schemes and
  builds the geometry once. Every building and road chunk then carries
  `MeshChunk.lookColours` (one sRGB byte buffer per look, decoded exactly
  by `decodeLookColours` / `LOOK_COLOUR_DECODE`), every tree and cosmetic
  tree `lookColours`, and the ground tint `lookPalettes` over its one class
  raster. Look k's colours equal a build with `colours: looks[k]`; without
  `looks` the build is unchanged byte for byte. `chunkMeshes` takes the
  per-look paints as its eighth parameter (`LookPaint`). An empty list, more
  than four looks, a malformed look or `colours` other than `looks[0]`
  throw `RangeError`.
- **The ground tint can mix its looks on the GPU** (`three`):
  `groundClassTexture` and `groundPaletteTexture` give the class raster
  (R8, nearest) and the mixed palette (one linear float row); on a tint
  with `lookPalettes`, `applyGroundTint` filters four class texels by hand
  through that palette, so a magnified class edge looks as the fixed tint's
  does, and `AppliedGroundTint.setLookWeights` re-mixes the palette.
  `setNeutral` sets the colour the tint fades to at its edge, on either
  kind of tint.

### Removed

- **`isPointInRing`** (`model`): nothing used it, and it copied the ring on
  every call. `containsPoint` (`spatial`) is the same test over `{ x, y }`,
  with longitude as x and latitude as y.
- **`rankPoiKinds`, `parseUsageCount` and `RankedPoiKind`** (`mesh`): the
  ranking of POI kinds by usage count read the `Count` column, which no
  longer ships; it now runs in a test over the usage counts the rule-table
  importer captures outside the package. `POI_MODEL_LIMIT` is still exported
  from `mesh`.
