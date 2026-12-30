# osm-h3 demo

Two views of the same OSM data, side by side:

- **Left, Leaflet** — the res-13 affordance grid and its region outlines over the
  OSM raster basemap. Click the map to move the simulated user.
- **Right, three.js** — the buildings extruded from exactly the same merged
  features, so a discrepancy is geometry rather than data.

```bash
pnpm run dev            # http://127.0.0.1:5186
                        # ?lat=&lng= points it anywhere you like
                        # ?site=<id>  jumps to a named place
pnpm test               # typecheck + unit + e2e
pnpm run test:e2e:headed  # watch the e2e suite drive it
```

Without a place in the address it opens over the larger city nearest to the
visitor (`src/visitor-start.ts.md`): the site's Worker picks one of the cities
in `GpsPlusSlamJs_SiteWorker/src/start-cities.ts` from the connection's rough
location. `?near=<lat>,<lng>,<country>` tries another visitor's place,
`?near=off` skips it. With no answer, as on the dev server, it opens on
**Manhattan at the Central Park edge**. The command bar's `location`
dropdown offers fourteen places worth looking at (`src/picker-places.ts`).

**`?site=<id>` reaches more than the dropdown lists, and that is deliberate.** It
resolves any picker id _and_ any id in the package's fixture corpus
(`CORPUS_SITES`), including the three the dropdown does not offer:

```
?site=sylt-westerland        # natural=coastline, where the ground stops being ground
?site=heidelberg-altstadt    # real terrain relief inside one tile
?site=berlin-alexanderplatz  # stacked U-Bahn/S-Bahn tagging with real layer values
```

Those three are the offline fixture corpus but not places anyone wants in a
dropdown, so the picker dropped them while this route kept them **reachable** —
which is what stops the places under test from drifting away from the places you
can look at. A valid `lat` and `lng` pair takes precedence over `site`.
If exactly one coordinate has a finite numeric value, the console warns
once and names the missing, blank or invalid coordinate.

When the link names a place (`lat`, `lng` or `site`) that is not usable,
the city opens at the camera target if `clat`, `clng` and `cdist` are valid.
That also holds when it names no place at all.
Otherwise it opens at the default place: an unusable place whose camera is
refused (a blank or missing `cdist`, or one beyond 100 km) opens there too.

## What this demo is for

Everything below it is verified against fixtures and the C# oracle, which proves
the port is faithful and says nothing about whether the result is _right for a
real place_. Four questions need eyes:

1. **Is `AFFORDANCE_RES = 13` (4.09 m edge) the right grain?** Too coarse and a
   footpath vanishes into its surroundings; too fine and the grid reads as noise.
2. **Are the unbounded scores practically thresholdable?** The model is
   multiplicative and deliberately unbounded, so a cell overlapped by five mapped
   features outscores the identical surface with one. The colour ramp is
   **logarithmic above the threshold** — equal ratios, equal colour steps — which
   is the honest presentation of a product; the scale is printed in the legend so
   the picture can be checked against the arithmetic.
3. **Do regions land in the right places?** The arithmetic is verified; the
   geography is not.
4. **Does the mesh layer produce sane buildings?** Wall normals, `building:part`
   suppression, roof shapes. The 3D material is deliberately **double-sided** so
   a wrongly-wound wall shows up as a shading oddity rather than disappearing.

Hover any cell for its score and the OSM elements that produced it, each linked
to openstreetmap.org — the provenance map is what turns "that looks wrong" into
"that is wrong because of way/12345".

5. **Does an agent route sensibly through a real place?** Click open ground in
   the 3D view and one NPC walks there along a drawn polyline (DEC-R11-3). The
   route is planned in the worker against an obstacle index over the barriers
   and buildings the scene draws, so **seeing the line go _around_ a city wall
   is the proof** — and a line that goes through one is a visible, reportable
   fact rather than a hidden mis-score.
   - A click on an affordance cell or a POI marker still selects it; a click on
     a building selects nothing (it blocks, so the agent is not sent to the
     ground behind it). **A click on a region slab now orders the agent**
     (DEC-R11-21) — the slabs cover much of the ground at a dense site, and
     while they outranked it the agent could not be ordered at all. A region's
     details are still one click away on the 2D map, and in 3D with the ground
     mode set to `none`.
   - Wall tops are unreachable by design this round (DEC-R11-10): there is no
     stair or ramp ingress, so an agent that ended up on a wall would mean a
     sub-threshold step had crept in.

## What it deliberately is not

- **Not an AR INSTRUMENT** - though there is now an AR mode, the distinction
  is fundamental. OSM footprints carry low-metre absolute error, plausibly
  larger than the fusion error one would be measuring, so **if buildings look
  offset in AR that is not a fusion finding and no bug should be opened from
  it.** On a 2D map a mis-scored lawn is unambiguously a scoring fact; in AR it
  is a scoring fact, a footprint fact and a pose fact superimposed.
  - What AR mode IS: a product feature — walk around and see the affordance data
    in place. It is judged on whether it feels right, which an instrument is
    not. **The map stays** (DEC-12); AR is an additional mode, not a
    replacement.
  - Entry waits for a first GPS fix, because the scene is anchored to the
    framework's `zero` and there is no re-anchoring later (DEC-R11-6).
- **Not a product.** No offline area management, no route prefetch, no settings.

## The ground modes

The ground picker (`ground-mode.ts`) chooses how the terrain is coloured, or
no ground:

- **Painted** (`cpu-painted`, the default): the lit
  ground smooth and matte with the framework's ground paint, a world-fixed
  mottle, under the land-use colours. It goes with the `painted` colour
  scheme, also the default. The scheme brings a bright light of its own by
  day (`painted-light.ts`): a higher exposure, a fill light and a pale haze,
  handed over to the usual light as the sun sinks from 12 to 3 degrees.
  Where the map names no land use but
  buildings stand close (a tenth of the ground around covered), the scheme
  paints the ground as homes, not its meadow green.
- **Analysis modes**: the plain lit ground, the slope treatment (isoclines
  and aspect tint) and the height ramp (did the elevation data load?).
  Faceted and slightly glossy, so every change of slope shows as an edge.

**The warm old town** (`scheme=oldtown`) is a trial of a second look on the
painted ground, made of colours and light only: mostly red roofs with a few
muted blue ones (by the building's id, so a reload shows the same town), cream
walls, beige lanes and squares, fields in patches of green and ochre, dark blue
water, a softer daylight and a warm haze far out. It has the painted light's
hand-over in the evening, so at night it has the usual night light. It is also
in the colour scheme list of the settings.

**The warm town for every city** (`scheme=warmworld`) is the same look with
another choice of wall and roof colours, for cities that are no old town. Per
building the first hit wins: the mapped colour, softened into the look; the
mapped material; in a flat-roofed or high-rise city towers from 40 m in
limestone, sand and grey-blue glass; then the old town's cream. Roofs are red clay only in a town whose mapped roofs are
mostly pitched; a flat-roofed or high-rise city gets pale gravel and stone.
`tagsoft=` sets how far mapped colours are softened. A town of flat-roofed low
houses whose roofs nobody mapped still gets red clay.

AR draws no ground and always builds the `today` colours with their light,
whatever the page is set to.

Older links may name a `gpu` mode (`gpu`, `gpu-slope`, `gpu-ramp`,
`gpu-painted`); it opens the `cpu` mode with the same colouring.

A link states the colour scheme only when it is not the default:
`scheme=today` is written to the address, `scheme=painted` is not. The ground
mode is read from `ground=` and never written. A key that a link leaves out
takes its default: `ground=cpu-slope` alone shows the slope ground in the
painted colours and light, and `ground=cpu-slope&scheme=today` the analysis
view with the Today light. A `light=` link without a scheme keeps the values
it states and takes the painted light for the rest.

Read-only link keys, read once at boot and never written back:

- `ground=<mode>` boots the picker on a mode; an
  unknown name boots the default with one console warning.
- `tagsoft=<strength>` (0 to 1) sets how far `scheme=warmworld` pulls mapped
  building colours into the look: 0 draws them as mapped, 1 gives them
  the look's lightness and at most its colourfulness, keeping their hue.
  Anything else is ignored with one console warning; every other scheme
  ignores it.
- `windows=engraved`, `glass` or `framed` draws invented windows on the
  buildings, in one of three looks; without the key the walls are smooth.
  Which windows a wall gets follows from the building's use, floors, year and
  neighbours (`GpsPlusSlamJs_Osm/src/mesh/front-rules.ts.md`), and the same
  building has the same ones at every visit. In the evening a share of them is
  lit. `windowfade=<metres>` (20 to 5000, default 350) sets where they begin to
  fade into the smooth wall. AR draws none.
- `paintevening=<high>,<low>` (two sun heights in degrees, the higher first)
  replaces the 12 to 3 degrees over which the painted light leaves; anything
  else is ignored with one console warning.
- `paintoct` (octaves, 1 to 3), `paintamp` (mottle amplitude, 0 to 0.15),
  `paintscale` (largest noise cell, 32 or 128 m) and `paintsun` (sun term
  weight, 0 to 0.25) tune the paint; `pr` (1 to 2) caps the pixel ratio.
  A number out of range is clamped and anything else ignored. Without `pr`
  the cap is 1.5 on a touch screen (a coarse pointer), which holds 60 fps
  on a 2.4-dpr phone where 2 drops to about 40 with no visible difference on that phone,
  and 2 on a desktop. With `perf=1` the exported log names the ground,
  these knobs, `ao`, `scheme` and `forests`, whether the ambient occlusion
  pass ran (`ao on` or `ao off`), and the cap with its source (`pr`,
  `coarse-pointer` or `default`). Its `load` section gives the time to the
  centre's first draw and to the settled ring's, each with its draws and
  triangles, the ring's cells, and the page's and the worker's memory (the
  worker reports it with each update), with the buffers of the largest mesh
  reply so far; with `ring=off` it has no ring
  figures.
- `cyaw` (heading the camera looks along, 0 north, 90 east) and `cpitch`
  (tilt below the horizon, 5 to 89) pin the view from the restored target
  and distance; each works alone, and a value out of range is ignored. A
  target outside the city the page loads drops both (see where the city opens,
  at the top of this file).
- `orbit=<seconds>` (5 to 600) turns the camera round its target at 6
  degrees a second (a turn a minute) for the given seconds, hands off, so
  `orbit=5` turns 30 degrees and `orbit=120` twice round; it ends on the
  view it began with. With `perf=1` an untouched page then logs frame
  times. It starts once the boot has landed, a full city is drawn and
  forest tiles are drawn, or none wait for data (with the forests off, once
  the city is drawn); a first build that fails keeps it waiting. Until then
  `data-orbit` reads `waiting`. A drag, a map zoom or a recentre stops it,
  and cancels it while it waits (`stopped`).
- `groundswitch=<seconds>` (0 to 600, with `orbit`) switches the ground to
  `cpu-painted` that many seconds into the orbit, once, so a `perf=1` log
  times the first switch's frame hands off; the log's `orbit` section
  gives the turn's start, the switch and the end on the frames' clock.
  With `ground=cpu-painted` it fires but switches nothing (the log's
  `ground.changes` stays empty), and a `groundswitch` at or past the
  `orbit` length never fires.
- `hazerim=<metres>` (2400 to 5568) ends the land in haze at that distance
  from the user; without it the haze follows the ground's end. The ground
  has measured heights every 12 m to 2.4 km from the user and every 48 m from
  there to 5.6 km, which covers the neighbour ring. The outer heights come
  from Mapterhorn alone and are used whole or not at all: if one tile fails,
  or they differ from the near ones by more than 30 m along the seam, the
  ground ends at 2.4 km. After a failed tile the page tries again by itself (see
  Network). With the globe the
  ground's rim is brought to the globe's heights (Mapterhorn at zoom 14,
  read along the rim and lowered by the Earth's curve under the flat scene),
  over a band of 300 m inside it, so the two meet without a step where both
  are drawn; the buildings, roads and trees in that band stand on the
  same heights. The ground 300 m or more inside the rim is unchanged.
- `cityShadows=off|auto|low|phone|high` picks the houses' shadows. Without the
  key it is `auto`: two maps, one following the view, one over the whole city,
  of 2048 texels on a computer and 1024 on a phone. `low` has one map. The maps are drawn again only when the sun steps, the
  houses change or the view moves on, never per frame.
- `treeform=trunk|crown` draws the mapped street trees with or without trunks.
  Without the key they have trunks. The woods have their own trees and do not follow it.
- `cityhaze=<0.25 to 4>` (a trial) lays a low haze over the ground from where the
  loaded cells end, so that the edge of the houses does not show; 1 is the usual.
  `fartown=<0 to 1>` (a trial) gives the land beyond that edge a town's colours in
  a rough pattern of blocks, where the houses reach the edge. Neither lies over
  water, and both leave between 3 and 12 km over the city. No draw call more.
- `streetlight=<0.5 to 4>` (a trial) lights the streets after sunset: the roads
  glow in a warm tone by their class, and points of light stand at the mapped
  lamps and every 35 m along a lit road that has none mapped. Not a light source:
  one draw call for all points.
- `nightbase=<0.25 to 4>` (a trial) gives the night a dim, cool, nearly grey light
  from sunset on, so that houses and streets can be told apart; 1 is the usual. It
  also corrects the tone curve for dark colours, which made the night black and
  garish. Deep in the night the sky glows a little too. Not in AR; no draw call
  more.
- `cloudshadow=1|2|3` (a trial) lets the city's clouds cast shadows on the
  ground, the woods and the buildings. The clouds drift then, and are smaller
  than without the key, so that a shadow has an outline a camera near the
  ground can see: 1 is the usual, 2 lighter, 3 from clouds twice as large. Not
  in AR, and not on a device whose sky has no clouds. A view at rest goes on
  drawing about 10 frames a second. With the globe its own cloud shadows
  take over between 2 and 4 km over the ground, and the city's weaken with the
  clouds that thin out above 2.6 km over the sea.
- `cityground=off|town|pavement|both` sets the ground of dense towns: as the
  mapped land use paints it, paved, with a pavement along the streets, or both
  (the default).
- `details=off` draws nothing near the camera only: no lines on sports grounds, no
  steps, jetties or gravestones. `graves=off` leaves out the stones alone. `lanelines=1` adds lane lines, `parktrees=1` trees in parks without any.
- `water=paint|still|moving` sets how water is drawn. `paint`: as a colour in the
  ground, with 2 to 4 m a texel. `still` and `moving`: up to about 1 km from the
  camera rivers, lakes, ponds, the sea and the basins of fountains get an exact
  edge, waves by their size, and the sky and the sun in them, and fountains a
  jet; with `moving` all that moves within 450 m. Without the key it is
  `moving`. Where the
  system asks for less motion nothing moves, whatever the link says. In AR water
  is not drawn.
- `weather=live` puts the hour's weather on the city's sky: the cloud cover,
  the haze's visibility (9 to 60 km, where the service gives one), the
  direction of the clouds' drift, and under a grey sky a softer sun with more light from the
  sky and fainter cloud shadows. The globe's sky and land take
  the same visibility. The weather comes from
  MET Norway (everywhere, from the running hour on) or Bright Sky, the German
  weather service's data (part of Europe, from two days back), up to six days
  ahead; for any other time the sky is today's fixed one. Past hours exist only
  where the weather stations reported them: an hour without a cover takes the
  nearest one within 3 hours, and where there is none the sky is the fixed one.
  An hour of the last 12 hours, or of the viewer's today, that no service knows
  shows the weather of now. Each device draws
  once which of the two it asks first; the other is asked when the first fails,
  takes longer than 5 s or cannot cover the time. The place goes out rounded to
  0.1 degree, no service is asked for it again before 3 hours have passed, and
  nothing is asked without the key. The answer stays in the browser, so weather loaded once
  needs no network later: rain, fog and visibility for a day, clouds and wind
  for the days the forecast covers. If both fail, the sky stays as it is, the
  console shows one warning, and a service that failed is asked again after 10 minutes; the
  page never waits. The service that answered is named under Credits, with its
  licence. Both allow commercial use; MET Norway asks sites with much traffic to
  go through a server of their own. The wind is seen only with `cloudshadow`
  (without it the sky stands still); not in AR. The weather follows the
  scene's time, so `date=` and `time=` pick its hour.
- **The whole Earth is always there**, without a key: the city stands in the
  globe at every distance, from the street with all mountains to the horizon out
  to the whole Earth. The Earth comes first: the land around the place (from
  farther out than 4 km the globe's coarse pictures before it), then the city in
  it. Zooming out to the whole Earth ends straight over the place. Until its first picture the page shows a plain sky and land under "Loading the
  globe". If the globe
  does not load in time, the city goes on alone, an `orbit` too, the page says
  "The globe did not load", and a `perf=1` log has `failed` as the last stage of
  its `world` section. With the browser's data saver on the globe is loaded too.
  The ambient occlusion (its box in the light dialog and `ao=off`) and the draw
  distance slider work on the city's own frames only, so the page shows both
  controls only when the globe is not there.

  `world=off` is a switch for the browser suite, not a view of the app: its
  software renderer needs seconds for a frame of air and clouds, so most of its
  tests open the page without the globe.

  The globe builds its shaders before it is shown, so no step stalls on them;
  the old picture fades out over the new one in a quarter second.
  City and globe share one ground colour, by the camera's distance from the
  point it looks at. Up to 2 km bare ground is the city's neutral; from there to
  8 km it goes over to the satellite picture's land, kept as bright as the
  painted map. The water beside the painted map comes in from 1.5 to 2 km, in the
  painted water's colour. The painted map and the houses go over into that base
  together, from 10 to 30 km, and the map's edge gets softer on the way, from
  40 m to 4.5 km wide. From 60 to 600 km land and water become the satellite
  picture as it is. Until then the globe's land has the city's light.
  The haze takes the mean air density between the camera and the land it looks
  at, and the light scattered on that way: the denser, the lower the visibility
  in the weather. The ground has all of it while the camera is up to 800 m over
  the sea, and only a fifth from 6 km up, so that the land seen from above is not
  veiled; from 80 to 3,000 km up it comes back as the Earth's blue rim. The clouds thin out while the camera is 2.6 to 20 km
  up, the most between 3.6 and 6 km, and inside their deck (2.8 to 3.2 km) there
  are none, so that they do not hide the place it looks
  at; seen from below they are unchanged. A link's `cdist` goes to 100 km
  (with `clat` and `clng`, which it needs, as in
  `?lat=46.98&lng=7.78&clat=46.98&clng=7.78&cdist=30000`, where
  `lat` and `lng` say where the city is built);
  the camera stands there from the globe's first picture on, unless the user
  moved it before or a `zoomrun` drives it.
  The linked camera and its angles are kept while the target lies near enough
  to `lat` and `lng`: up to 76 km away at a `cdist` of 900 m, 252 km at 10 km
  and 798 km at 100 km. Beyond that the page's flat ground would float over the
  Earth by more than half the camera's distance, so the link opens the default
  view of its place.

- `clouds=live` gives the globe today's clouds: NOAA's hourly
  global infrared satellite mosaic (GMGSI), fetched once from nowCOAST's map
  service when the globe first loads (a globe made again after AR reuses
  it), replaces the fixed cloud map after it is decoded. With the
  browser's data saver on, the picture comes at half size (about 20 km a
  pixel instead of 10). The credits list
  "Clouds: NOAA GMGSI via nowCOAST" whenever the key is on, also while the
  picture loads or when it failed. The
  clouds hold still (no drift). Beyond about 70 degrees of latitude the fixed
  map stays. Limits: the picture is a few hours old, low fog and stratus are
  warm and show as clear, and cold snow and ice can show as cloud. A failed
  or slow fetch keeps the fixed map, with one console warning. Without the
  key nothing is requested.
- `clouds3d=before` draws the globe's volume clouds in the look before the soft
  light and the streaks of ice, to compare the two on one device. Without the
  key, or with another value, the clouds are the ones everybody gets.
- `zoomrun=<seconds>` (20 to 600, without `orbit`) drives the
  camera out to the whole Earth and back, hands off, from the globe's first
  picture on; with `perf=1` the log
  dates the distances it passed. A drag stops it.
- `ring=off` draws only the res-7 cell the target lies in, for comparisons.
  Only the exact value `off` does, and the browser's data saver (see below);
  without the key, with `ring=1` and with any other value the page also draws
  the six cells around it (the neighbour ring), nearest first, one at a time after the centre has drawn:
  buildings, roads, paint and the forests, on measured ground. The centre
  never waits for it, and it reuses the tiles the background prefetch
  fetches anyway, so it costs no extra download. A move re-centres it and
  lets go of the cells that left it.
  - With the browser's data saver on, a link without the `ring` key draws only
    the cell the target lies in, and its neighbours are not downloaded, so the
    city ends at that cell's border; the status line says so. The exception is
    a neighbour the scoring needs: near a border it reaches into the next cell,
    which is then downloaded and drawn too; a quest search likewise downloads
    the cells its reach needs. A link that names `ring` wins:
    `ring=1` loads and draws the neighbours. `ring=off` with the data saver
    downloads no more than the data saver alone.
  - A neighbour cell the map server refused is asked for again after 30, 60
    and 120 seconds without a move, then given up until the next move to
    another cell.
  - The city is built cell by cell, the one under the user first. An arriving
    cell costs its own build in the worker, one repaint of the ground over all
    cells there are and, once no other cell is waiting, the pedestrian squares
    that reach over a cell's edge. The map, the status dot and the error message
    do not change for it. A refused cell costs no build.
  - A drawn cell whose bridges a neighbour knows more of is built once more, after
    all missing cells and once no neighbour is due. Until then a deck at a cell's
    edge can lie wrong, by up to 1.9 m where it was measured.
  - In midtown Manhattan with all seven cells the repaint takes 0.5 s and the
    squares 0.3 s, together 0.8 s beside a longest worker block of 2.3 s
    (painted ground, measured in Node on a desktop computer).
  - A start that takes more than 10 s says so over the 3D view. If the worker's file
    has not come by then, it is asked for once more.
  - A tap comes first and waits for at most one such step: one cell's build with
    its repaint, and the squares if it was the last. The old city stays on
    screen until each cell's new part replaces it, which a move, better heights
    and another colour scheme need for every cell.
    If a rebuild fails, the cell keeps its last drawing until a retry
    replaces it or the cell leaves the view. A refresh retries failed builds.
  - Beside the seven cells the city keeps up to six cells visited before, the
    nearest ones, also with `ring=off`.
  - A building cut by the edge of a cell's data can differ there: a plain outline
    beside its parts, or another invented height or roof.
  - It holds up to six cells' features in the worker; its draws and triangles at
    the camera in use are in the `load` section below.
  - What it measures: with `perf=1` the log's `load` section gives the
    time to the centre's first draw and to the last ring cell drawn, the
    draws and triangles at both, the page's JS heap and the worker's
    (`performance.memory`, Chrome only, one thread's JS heap without GPU
    memory; the worker's is reported only where the browser offers it
    there, which Chromium does not), the worker's heap before and after the
    last city build and the buffers of the largest reply so far,
    and the features held by the index and the ring. No reading shows the
    peak inside a build. With `orbit`
    the turn starts once the ring has settled, so its frame times are the
    seven cells'.
  - The scene pane says `data-ring` (`loading`, then `ready` once every
    neighbour cell is drawn or given up), `data-ring-cells`
    (`held/wanted`) and `data-ring-forests-waiting` (forest tiles still
    waiting on a cell inside the seven).

## Structure

Everything that can be wrong in an interesting way is pure and unit-tested:

- `demo-pipeline.ts` — fetch → `AffordanceIndex` → cells + regions. No DOM.
- `heat-colours.ts` — the log ramp and the scale description.
- `pick.ts` — what a click in the 3D view selected, as a precedence decision
  with no renderer in it.
- `agent-route.ts`, `route-path.ts`, `agent-cycle.ts` — the NPC route: planning
  it, turning it into scene geometry and a walk, and the click that orders it.
- `scene-content.ts` — the map content as one subtree with a swappable parent,
  and the axis change between this demo's scene (X=East, Y=Up, Z=−North) and the
  GPS-world frame (NUE). The AR seam.
- `ar-origin.ts`, `ar-button-state.ts` — the `lon`/`lng` adapter, the geoid
  datum sign, the entry gate, and what the AR button shows. All pure, because
  every one of them fails silently and as something else when wrong.
- `ar-mode.ts` — the WebXR session lifecycle. Tested against a mocked framework
  session; a real one needs a device.
- `ar-sight.ts` - what AR leaves out: trees and markers more than 1100 m from
  the user (the AR camera ends at 1000 m, in full fog). Buildings, roads and
  areas past the far plane are dropped by the renderer already. It follows
  the user and ends with the session.
- `perf-log.ts`, `perf-log-panel.ts` - the `?perf=1` frame readout's log and file export button (shares on a coarse-pointer device with file sharing, downloads as `YYYY-MM-DD-HHMM-osmdemo-perf-log-<id>.json` otherwise, built on the framework's `perf-recorder` and `shareOrDownloadBlob`).
- `view-forests.ts`, `forests-switch.ts`, `forest-perf.ts`, with the
  library's forest provider (`createForestProvider`, in the worker) and forest
  layer (`createForestLayer`, on the page) - the forests: the worker builds each
  zoom-16 forest tile from the mapped woods and caches it, the page asks for the
  tiles around the camera and hands them to the library's forest renderer, the
  World section's switch shows or frees them (`?forests=off` boots them off),
  AR hides them, and `?perf=1` logs their cost (`forestdensity=`,
  `forestnear=`, `forestfar=`, how far from the eye the far trees are
  drawn, 4800 m by default, and `forestreach=`, how far around the camera's
  target trees are planted, 2500 to 4800 m, 3500 by default, are the
  measuring knobs; the detail crown set near the eye
  is the default, `trees=plain` draws the plain crowns instead, and
  `treedetail=` is the detail set's radius in metres, 1200 by default, inside
  a near ring of 1440 (`forestnear=`); any rung whose near ring is below it
  caps it at that ring: the governor's 250 m rungs, and rung 0 too with a
  `forestnear=` below the radius. On a phone too slow for that the governor
  first steps to rings of 300 and 400 m with every tree still drawn;
  `woodsauto=off` holds the wide rings, and
  `woodsauto=off&treedetail=300&forestnear=400` that first step).
  In the exported log, `sections.forests.firstNearMs` stays `null` until
  the renderer accepts its first tile with a tree in the initial near ring. It records
  that time even when neighbouring tiles still wait for OSM data.
- `map-view.ts`, `building-view.ts`, `main.ts` — drawing and wiring only.

### Looks on trial

`src/variants/` holds numbered looks to choose from, each behind a key of the
link and off without it. What is not chosen is deleted.

- `areas=1` to `18`: the game areas as outlines, webs, patterns, glows or a low
  wall in place of the filled sheet; from 11 on the single tiles stay readable.
  They have colours of their own without blue and green
  (`src/variants/area-colours.ts`); the flat map keeps its ramp.
- `statues=1` to `4`: monuments as one figure, as forms by their kind, in one
  colour, or with the mapped height and material.
- `signs=1` to `4`: shops and restaurants with quiet signs at the door, clear
  ones, clear ones only nearby, or none.
- `roofdetails=1` to `3`: chimneys and roof boxes; also vents and parapets; also
  dormers.

## Attribution

OSM data is ODbL. Both the basemap and the derived grid are shown here, so the
`© OpenStreetMap contributors` attribution on the map is required, not optional.

The map has one footer line at its bottom right, "© OpenStreetMap | Credits |
Legal": the OSM credit always visible and linked to its copyright page,
"Credits" opening every source's credit (the elevation tiles included, and
the weather service's while `weather=live` shows its data), each linked,
and "Legal" the site's legal notice and privacy page. What each
provider requires is in `src/attribution-view.ts.md`.

## Network

Ground heights that take longer than 12 s leave the city on flat ground for
now; an answer within 45 s then moves ground, houses and camera to the real
height. Without one the page asks again after 30, 60 and 120 s, and then says
that the ground heights are missing. A single tile that does not come is asked
for again the same way, without a word: its part of the ground takes the mean
height of the rest meanwhile. Moving to another place starts anew.

`pnpm run measure:heights` measures on real height tiles how many of the drawn
cells a step of the user changes
([sidecar](scripts/measure-height-steps.mjs.md)).

`pnpm run prefill --fill` asks the tile store for up to 100 missing
example cells by default. When cells are still missing, the last line after any failed requests
counts cells left unasked by `--max`. A full backlog can also leave a requested cell missing.

With `weather=live` the page also asks `api.met.no` or `api.brightsky.dev` for
the weather, at most every 3 hours per place rounded to 0.1 degree while they
answer; without the key it never does.

When the map servers refuse the cell the target lies in, the page asks for it
again by itself: 30 s after the refusal, then after 1, 2, 4 and every further 5
minutes, one request at a time, beside at most one neighbour's download,
because the fallback servers are run by volunteers. Without the data saver both
can be open at once: they then use both of the page's download slots, and
another cell the user needs waits until one is free. Each wait is up to a fifth longer at random, so that many phones
refused at one moment do not return at one moment. It stops when the cell
arrives (the city is then drawn), on a move to another cell and with the page.
With the data saver on (and no `ring` in the link), a neighbour the scoring
needs near a border is asked for again in the same way; otherwise that is left to the background download of
the neighbours, and the scores near the border take the neighbour in at the next
tap or change of the category. A tap or a change of the category asks at
once, as always.

Fetches live Overpass on first use and caches to OPFS (falling back to memory).
A res-7 tile is tens of MB; **do not clear the cache casually** — the public
instances are donated infrastructure with a shared budget.

## Tests

- **Unit** (`src/*.test.ts`) — the pure parts: the log colour ramp and its scale.
- **E2E** (`playwright-tests/`) — what is actually **drawn** and what actually
  went **over the wire**, because every failure mode this app has is silent.
  Notably:
  - a **pixel-level** check on the 3D canvas. A present canvas of the right size
    proves nothing — a camera inside a wall, an empty mesh and a render that
    never ran all look identical. The suite reads the drawing buffer and counts
    non-background pixels, which is why the renderer sets
    `preserveDrawingBuffer`.
  - a **shader link count** over every layer switch and two moves. Each program
    may be linked once: a redraw that lets a program go links it again in the
    next frame, which freezes the page while every picture stays right.
  - a **request count** across a reload, which is the only way to see the OPFS
    cache working: the map looks the same whether or not it refetched.
  - a **paint-order** assertion on the region outlines. It earned its place
    immediately — the source comment claimed regions were drawn under the cells
    while the code drew them on top, and nothing else could have noticed.

**The e2e suite never touches the network.** Overpass, the rule sheet and the
basemap are all answered from checked-in data. That is about donated
infrastructure before it is about determinism: the public Overpass instances
allow roughly two slots per client, and a CI suite hammering them on every push
would be an abuse rather than a flaky test. The interception is at the HTTP
layer, so `OverpassSource`, the parser, the cache, the OPFS store, the scorer
and the mesh extruder all run for real.
