# `src/building-view.ts`

## Purpose

The three.js view: buildings and trees built from the same merged features the
map scored.

## Public API

- `class BuildingView` - `render(city: PlacedCity, groundTint, layers?, context?): BuildingStats`
  (the geometry is built in the worker; this class hands it to `CityLook`,
  which draws it part by part through `city-parts.ts`),
  `renderCells(mesh)`, `setTerrain(field | undefined)`,
  `setGroundDebug(enabled)`, `clearScene()`, `resize()`, `dispose()`,
  `followRoute(path)`, `clearRoute()`, `agentAt()`, `cameraView()`,
  `lookAtFrom(target, distanceM)`, `setViewAngles(angles)`,
  `markOrbitWaiting()`, `startOrbit(seconds, cue?)`,
  `attachContentTo(root, frame)`, `localRoot`.
  - **`attachContentTo` / `localRoot` are the AR seam** (plan milestone 0). The
    map-derived content — the layer group, the cell mesh and its outlines —
    lives on a `SceneContent` root that can be handed to the framework's scene
    graph and taken back. **The `frame` argument is not cosmetic:** this view's
    scene is X=East, Y=Up, Z=−North and the GPS-world frame is NUE, so
    attaching without `"gps-world-nue"` renders the city 90° off. See
    [`scene-content.ts.md`](scene-content.ts.md) for the mapping, what stays
    behind, and why picking in AR needs the raycast set resolved first.
    Navigation is `MapControls`, attached internally; there is nothing to call —
    but the view now REPORTS it through the `onCameraMove(view)` option, fired on
    every `change` and deliberately unthrottled, because sampling is a policy the
    page can see and the view cannot (DEC-R13-7, `throttle.ts`).
  - `lookAtFrom` translates then dollies, both relative, for the same reason
    `recentreOn` exists: recomputing the camera from a distance and two angles
    would place the target correctly and quietly re-derive the ORIENTATION —
    which is exactly the pose data DEC-R13-7 chose not to store.
- `TERRAIN_SPACING_M` — 12 m, the Terrarium z13 pixel pitch at this latitude.
- `MeshLayers` and `BuildingStats` — **re-exported from `mesh-layers.ts`**, which
  owns them because it owns what they describe. `BuildingStats` is `volumes`,
  `parts`, `triangles`, `guessedHeights`, `approximateRoofs`, `trees`, `plates`,
  `plateTriangles`.
  (`treeConePosition` was removed in W6: trees are instanced now, and the ENU→
  scene reflection comes from the package's `packInstances`, which is tested where
  it lives.)

- **The light dialog**: `setLightSettings(settings)`
  holds the settings (`light-settings.ts`) and applies them through the sun
  step `setSunAndLight` at the held sun, so the exposure, the haze and its
  veil reach the rig in one `rig.setLight` (the haze's start then
  written to the view's own fog, `fog.near = hazeStartRatio x fog.far`; the
  view's fog object, not `scene.fog`, because an AR session swaps that), and
  the sky light on buildings before every render (one private
  `prepareFrame` for every render path). `setFarPlane` reads the same ratio
  back from the rig, so the render-distance dial keeps a lowered start.
  `measureLight({ withMargin = true })` renders and reads with
  `gl.readPixels` straight after each render, so each read is the frame just
  drawn with the grid as set: the lit-surface brightness with the heat grid's
  mesh and outlines hidden, and the chroma they add (`null` when no grid is
  drawn or `withMargin` is false, which skips the second render). The order
  of that work, the AO reused across the grid toggle and the redraw it
  saves live in `light-measure.ts` (its sidecar carries the measured cost).
  The grid is restored as found, also when a render throws.
- **One sun step, one atmosphere update:**
  `setSunAndLight(angles, settings, light)` moves the sun and sets the light in one
  `atmosphere.setLight(light, angles)` (one sky rebuild, one bake), where a
  light update then a sun update were two. `setLightSettings(settings)` is
  `setSunAndLight` at the held angles with the settings' own light
  (`rigLightOf`); the time-of-day blend passes its mixed light
  (`look-light.ts`). Every sun step ends in `finishSunStep(direction)`, the
  one place that aims the sun light and its target and sets the surface
  gain.
  - With `?perf=1` each step is timed into the perf log (`perf-log.ts`,
    "Sun steps"): first a 1x1 `gl.readPixels` waits for the GPU to finish
    the frames before it (`gpuWaitMs`), then `rig.setLight` alone is timed
    (`stepMs`), with whether the visibility changed and so rebuilt every
    sky table (`allTables`, from `rig.rebuildsAirFor`: while the live
    weather's visibility holds the sky, the dialog's does not rebuild it). The readback only moves that wait ahead of
    the step; without `?perf=1` none of it runs.
- **`atNextFrame(task)`**: runs `task` at the start of the next frame,
  before its render, and schedules that frame; returns a cancel. One task at
  a time (a new one replaces the old); while suspended (AR) it runs at once,
  and `suspend()` runs a pending one. The sun follower queues its sampled
  sun step here, so the step's GPU work lands in a frame instead of between
  two.
- **`drawsBlend`**: whether the drawn mesh is the time-of-day blend
  (`CityLook.lookWeights !== undefined`); the sun follower blends the light
  only then.
- **`drawnScheme`**: the scheme the drawn city was built in
  (`CityLook.drawnScheme`), undefined before the first full mesh; the sun
  follower lights the painted city by it.
- **The sun:** `initialSun` (constructor option, the angles the sky is built
  for); every later move is `setSunAndLight`. The view only draws
  the angles it is given; WHERE the sun is (the real sun for a place and a
  date) is `sun-clock.ts`'s job, owned by `main.ts`.
  Replaced `setTimeOfDay` / `timeOfDayValue` (the retired plausible day).
  Each sun change also sets the noon brightening (`surfaceGainAt`), HELD on the view and re-applied after every rebuild,
  because new meshes arrive at factor 1.

## Invariants & assumptions

- **`TERRAIN_EXTENT_M` is imported from `heightfield.ts`, not owned here.** It
  moved on 2026-07-31 because the worker needs the same number (to clip ground
  plates before triangulating) and must not import three. This file uses it for
  the haze's rim and the shadow's reach until a field says how far its ground
  goes; there is no re-export, so other
  consumers import it from `heightfield.js` directly.
- **Frames are scheduled ON DEMAND, never in a permanent loop.** The scene is
  static except while the camera is moving, so `requestFrame()` coalesces to one
  pending rAF and the `controls` `change` event drives it. A permanent loop was
  the first attempt and was measured to make the e2e suite ~6x slower
  (21 s -> 2.2 m) and push one test into a timeout; on a phone it is a scene
  that never stops drawing. Damping still works: `controls.update()` emits
  another `change` while the camera eases, which schedules the next frame, so
  the sequence sustains itself and then stops.
  - **The walking agent is the ONE thing that schedules a frame from inside a
    frame** (stage 4, DEC-R11-15), and it stops on its own: the callback only
    re-arms while `advanceWalk()` returns `true`. A walk that never finished
    would be the permanent loop this whole invariant exists against — which is
    why `pointAlong`'s `done` is asserted as hard as its position, and why the
    e2e's second half asserts the scene going QUIET rather than moving.
    - **SINCE ROUND 13 IT TAKES TWO CONDITIONS, NOT ONE**, and the second is the
      part a future reader most needs: `advanceWalk()` returns `false` only once
      `pointAlong` reports `done` **AND** `followerSettled` agrees. The agent is
      a damped body now (`agent-follower.ts`), so it is ~2.4 m behind when the
      path is consumed — ending on `done` alone froze it short of its
      destination, with the drawn line finishing somewhere it never reached.
    - The invariant survives because the follower **provably settles**: a
      property test pins that it reaches the end of any generated route, so
      `false` still means "nothing is moving" rather than "the path ran out".
  - **`data-frames` on the container is the observable behind that.** It is a
    monotonic counter written in the same callback, and it joins the family
    `publishFrameState` started with `data-frame-origin` and
    `data-ground-centre`: "the scene went quiet" has no machine-readable
    definition otherwise, and a screenshot comparison also passes for a scene
    that stopped drawing entirely. `data-route` and `data-agent` are the other
    two members — the second exists so "the agent did not teleport back to the
    start" is assertable.
  - **The route's material must be `transparent`.** `WebGLRenderer` draws the
    opaque list first and `renderOrder` only sorts WITHIN a list, so an opaque
    line with `RENDER_ORDER.route` ranks above the translucent layers in the
    table and loses to them on screen. That is the #256 finding on the
    underground lines, repeated here and caught in review on #274.
- **`dispose()` cancels the pending frame FIRST.** An orphaned frame callback
  touching a disposed WebGL context crashes rather than leaks.
  - This is why `clearRoute()` is split into a `removeRoute()` that does not
    repaint: `dispose()` calls the latter, because the public form requests a
    frame and would schedule one behind the cancellation's back.
- **The route and the agent live on the SCENE, not on `this.group`** — for the
  same reason the affordance grid is also kept out of the group (though the grid
  now sits on `this.content`, see below): the
  group holds only what the city's parts put there, and a route dropped by an unrelated republish
  would read as the agent having been cancelled. The scene's frame is fixed
  (round 5B), so a publish does not invalidate their coordinates; only a
  re-anchor does, and `main.ts` calls `clearRoute()` there.
  - **The agent mesh is removed but NOT disposed by `clearRoute()`.** It is built
    once and reused for every route; freeing it there would make the second route
    draw nothing at all, which three does not report as an error. `dispose()`
    frees it.
- **The raycast set gained the ground and the buildings in stage 4**
  (DEC-R11-17). Buildings are still not selectable — `resolvePick` stops at the
  first one and never returns it — but they must be RAYCAST so a click on a
  facade does not fall through to the ground behind it. The ground carries
  `userData.ground`, and the marker and the membership are one fact rather than
  two: setting the membership without the marker is a silent no-op, which is
  exactly how the first implementation failed (the ray hit the plane, the hit
  could not be identified, and the click read as a dead control).
  - **The ground joins it only while `visible`.** three's raycaster does not
    skip invisible objects, so `visible` has to be checked here.
  - **The ground answers the ray itself** ([`ground-raycast.ts`](./ground-raycast.ts.md)):
    one hit, found by walking its grid.
  - **Picking blocks on the DRAWN volume; navigation blocks on the SOLID one.**
    `solidBuildingFootprints` lets an agent under a `building=roof` canopy and a
    `min_height > 0` arch, while `userData.solid` is per CHUNK and a chunk
    cannot say which of its buildings is passable — so a canopy is walkable and
    still swallows the click. Known gap, not an inconsistency to close by making
    canopies solid again.
- **`agentAt()` is where the NEXT order plans from.** Reading the user's
  position for both is what shipped first and made the agent teleport back to
  the start on a second order without moving. `undefined` until the first route
  and again after `clearRoute()`, so the user's position is only the start.
- **`MapControls`, not `OrbitControls` (DEC-5).** Pan-first suits a top-down city
  view. Both ship inside the `three` package the demo already depends on, so
  neither is a new dependency.
- **`guessedHeights` counts BUILDING heights, not terrain**, and the word
  BUILDING in the status line is now MORE load-bearing than when finding M13 was
  raised, not less. It was originally ambiguous because there was no terrain at
  all to confuse it with; since W11 there is, and the status line carries a
  second height (`terrain ±N m`) right next to it. The two numbers answer
  different questions: how many footprints had no `height` tag, and how much
  relief the DEM found.
- **What is redrawn keeps its shader programs.** The materials of the grid's
  faces and outlines, the underground lines and the route are held for the
  view's life and only their geometry is replaced; `clearScene()` draws an
  empty city instead of clearing it, so `city-parts.ts` keeps its spares. A
  program that lost its last material would be linked again by the next frame,
  which blocks the page. `dispose()` frees all of them.
- **`clearScene()` clears AND repaints**, with a requested frame. The view
  renders on demand, so a clear without a repaint would leave the last frame in the drawing buffer with
  nothing to ever overwrite it — the pane would keep showing buildings that are
  no longer anywhere in the app's state. The lamps, the haze and the far town go
  with the city; the lamps also with the `roads` layer, along which they stand.
- **`resize()` repaints too, and sets the new size only in the frame that
  draws it.** `setSize` reallocates the drawing buffer, which CLEARS it, so a
  size set at once leaves the pane blank until the next drawn frame: a second
  or more while frames are held for a compile. `resize()` therefore only notes
  that a size is due and requests a frame; the frame (or `measureLight`) takes
  it just before drawing, and until then the style sheet stretches the last
  picture. Without the request the picture would stay stretched until the user
  drags the camera. **Code that changes the canvas size must go through
  `resize()`**; the callers are the container
  `ResizeObserver` and the mobile sheet drag, and the sheet
  drag is the harsh one because it calls `resize()` on every pointer move
  (coalescing in `requestFrame` is what keeps that to one frame per animation
  frame).
- **The CANVAS is sized by CSS and the DRAWING BUFFER by `setSize` (W1, finding
  R3-2), and the two must not both be driven from three.** `setSize(w, h, false)`
  writes the width/height attributes — `size x devicePixelRatio`, the buffer —
  and skips `canvas.style`; `index.html`'s `#scene canvas { width: 100%; height:
100% }` supplies the layout box. With neither, the element laid out at its
  attribute size: 2-3x its container on a phone, which puts the projection centre
  (and every orbit pivot) outside the visible box while every pixel assertion
  stays green. Passing `updateStyle: true` as well would write an inline style
  that beats the stylesheet, so the rule would silently stop being the mechanism.
- **The size trigger is a `ResizeObserver` on the CONTAINER, not a `window`
  listener.** Since the command bar the container no longer shares the window
  with a header row: the bar and its panels float over both panes, so opening a
  panel or turning the cells on never resizes the canvas (asserted by
  `playwright-tests/hud-layout.spec.js`). History: the container was the `1fr`
  row of a `auto 1fr` grid, so it shrank
  when the header grew — and the header grows with no window resize at all, as
  soon as the status line fills in and wraps. Measured at 1280x800: the drawing
  buffer sat **109 px taller than its container** for the whole session, on a
  stale camera aspect. The observer covers window resize, rotation, the sheet
  drag and (then) the header collapse in one place.
- **The sky is the framework's physical atmosphere, through
  [`atmosphere-rig.ts`](atmosphere-rig.ts.md).** It
  owns the visible sky, `scene.environment` (a PMREM bake of the sky), the sun
  light's colour and intensity, the fog colour (the sky's horizon, re-read at
  every sun change) and the physical distance haze, which `prepareFrame`
  re-applies before every render so rebuilt materials and re-assigned
  `onBeforeCompile` installers keep it. Grading: Khronos Neutral at
  0.5 / 0.6 (ACES at 0.5 before); the sky's
  natural light gets −3.15 EV with adaptation 0.83 (the owner's light
  defaults, DEC-LIGHT-9/10), a data view measured against both DEC-R4-5's
  margin and the lit city's brightness (`atmosphere-rig.ts`), the fixed ambient light is gone,
  and a device without float render targets gets the rig's CPU fallback. The
  bullet below is the HISTORY of how `scene.environment` came to be used at
  all, kept because its failure mode (a silent non-draw) still applies.
- **The sky texture is a BACKGROUND only. Never assign it to
  `scene.environment`.** W20 did, and it took the entire scene down: three.js
  routes any environment map through its CubeUV path, which expects a
  PMREM-processed texture. Given a raw equirect `DataTexture` it emits integer
  `CUBEUV_*` defines into float assignments, and every `MeshStandardMaterial`
  fragment shader fails to compile with
  `'assign' : cannot convert from 'const int' to 'highp float'`.
  - **three.js does not throw for that** — it logs and silently does not draw
    the material. Buildings, trees, plates and the ground plane all vanished
    while the status line still reported "21 volumes" and the whole suite stayed
    green, because every pixel assertion was satisfied by the one surviving
    `MeshBasicMaterial`, the affordance grid. This is also the real cause of what
    W11 recorded as the plates "known gap".
  - **PMREM was ruled out for a reason that has since expired (N1).** The note
    here read _"PMREM-processing the gradient does not rescue it: the texture is
    one pixel wide, which is degenerate for the equirect-to-cube-UV
    projection"_ — and **W14 widened the sky to 256 × 64 the same day**, so it is
    no longer degenerate. A `PMREMGenerator` pass is available again.
    - **Not taken, deferred (DEC-R5-8).** The round-5 notes ask for a
      better-looking ground and the answer is being searched for by prompt rather
      than guessed at; doing the lighting twice is what is being avoided.
    - **If it is picked up, it needs a draws-anything test** — a difference count
      against a materials-off frame, not an assertion that the field was set. The
      outage was invisible to property assertions.
  - Three other comments in the tree repeated the same wrong claim and were
    corrected with it: `sky-gradient.ts`'s header, the `sky` field docstring, and
    the constructor comment. All three told the next reader to re-add it.
  - The sky-tinted fill the environment map was contributing now comes from a
    `HemisphereLight` whose colours match the gradient's horizon and the ground —
    a light rather than a texture the PBR shader has to sample, so there is no
    shader-compilation surface at all. DEC-R2-1's moving facet edges come from
    the directional light's specular highlight and low roughness, not from an
    environment map.

- **It draws geometry the WORKER built; it no longer builds any.** `render()` used
  to take the merged features and call `buildBuildings`/`buildTrees` itself. Both
  moved into `worker/demo-worker.ts`, because the features are ~21 MB and must
  not cross the boundary to produce geometry that crosses back — the package's
  mesh output is `Float32Array` precisely so the BUFFERS transfer instead. The ENU
  frame anchoring and the terrain sampling moved with them.
  - The invariant that mattered is unchanged: the geometry is still built from
    exactly the features the 2D view scored, because one pipeline still produces
    both. Two fetch paths would let a discrepancy be the data rather than the
    geometry.
- **The package produces buffers; this file makes meshes.** `osm-h3`
  must not depend on `three`, so it stops at `Float32Array` /
  `Uint32Array` and the consumer does the three lines that follow. That split is
  what made moving the build into a worker a small change rather than a rewrite.
- **Materials are DOUBLE-SIDED on purpose.** A wrongly-wound wall should show up
  as a shading oddity rather than disappear; backface culling would hide exactly
  the class of bug this view is here to find.
- **The ENU frame is anchored at the user, not the tile**, so mesh coordinates
  stay small and float32 vertex buffers stay precise where it matters.
- **Trees arrive in ENU and must be reflected here.** `mergeMeshes` output is
  already in the render frame (`-z` north), but `TreePlacement.position` is a
  placement rather than a buffer and stays ENU (`+y` north). Since W6 the
  reflection is applied by the package's `packInstances`, the same one
  `cell-mesh.ts` applies by hand.
  Skipping it — which this file did until 2026-07-29 — put every tree on the
  wrong side of the origin, 100 m from the building it belongs next to, while
  the forest stayed self-consistent and so read as a data problem.
- **One merged batch is right HERE and wrong in general.** The package's guidance
  is to batch per res-8/res-9 cell, because a batch spanning a 2.81 km fetch tile
  defeats frustum culling. This view shows one working set and is always wholly
  on screen.
- **`guessedHeights` and `approximateRoofs` are surfaced.** They are the mesh
  layer's two honesty flags and this is the only place they become visible —
  which is how the census figures (16 % with `height`, 12 % non-flat roofs) get
  confirmed on real data rather than quoted. With skeleton roofs,
  `approximateRoofs` counts roofs that are NOT the tagged shape over the real
  outline (fallbacks, gambrel and round off a rectangle); a non-rectangular
  footprint alone no longer counts, so the figure dropped (on the 13 corpus
  fixtures, 125 of the 508 ridged roofs before M2, 48 after).
- **OPEN FOLLOW-UP: this view has NO north reference, and that is a real gap.**
  The camera is parked at `(140, 110, 140)` looking at the origin, with nothing
  in the scene naming a compass direction — so a city mirrored north/south looks
  exactly like a correct one.
  - That is not hypothetical. `osm-h3` emitted a left-handed mesh
    frame (ENU north at `+z`) until 2026-07-29, and this view — whose whole job
    is to make the mesh checkable by eye — could not show it. It was found in a
    code review instead, and fixed as a breaking change.
  - Adding a debug axis or a north marker closes the loop that let it through.
- **The `ResizeObserver` is held in a field and disconnected in `dispose()`.** An
  observer that outlives disposal calls `setSize()` /
  `updateProjectionMatrix()` on a renderer whose GL context has been released.
  Harmless while nothing calls `dispose()`, but the method exists to be called.

## The AR sun shadow's casting

- `setArShadowCasting(on)`: a HELD input of the city shadows
  (`city-shadows.ts`), which derive the caster mode from it, the suspended
  state and the city tier, and write both shadow flags from OsmDemo's layer
  table. With no city tier, while on, every object tagged at build time
  (`ar-sun-shadow.ts`'s `markArShadowCaster`: ground POI pins, quest
  beacons, the test pole) casts, and nothing else does. Re-applied after
  `render()` and `setQuestBeacons()`, because rebuilt objects are born not
  casting (a source-text test pins both re-applies).
- `arShadowCasterSignature`: `generation:count`, bumped on every re-apply;
  the shadow map's `casterGeneration`.
- `setCityShadows(tier)`: the building shadows' tier in effect (`off`,
  `low`, `phone`, `high`; `main.ts` passes `selectEffectiveShadowTier`).
  Published as `data-city-shadows`. Each frame, before the render, the
  city shadows' `frame` decides which maps render (a sun step, a caster
  change, a re-centre or a zoom step; never an orbit); a split frame asks
  for one more frame. `data-city-shadow-renders` counts the map renders.
  `finishSunStep` hands the sun direction over, the mesh build and the
  woods governor's step count as caster events, `suspend` releases the maps
  and `resume` renders them once. `?perf=1`'s log carries the tier, the
  map renders and the CPU ms of the last frame that rendered a map.
- `switchCityShadows(tier) -> Promise<string | null>`: the light dialog's
  switch. Moves to `tier` (`setCityShadows`) and compiles every program for
  it with the framework's `compileAndCheckPrograms` while frames are HELD
  (`requestFrame` schedules nothing; the view keeps its last frame), so the
  recompile never lands in a frame. It waits with `compileUntilReady`, not
  three's `compileAsync`: a city part replaced meanwhile disposes its
  material, and three's wait would then never end; the part that came
  instead is compiled and checked too. A frame already scheduled when the hold
  starts is cancelled (`cancelFrame`, as `suspend` does); a queued
  `atNextFrame` task stays queued and runs in the frame the hold ends with.
  Resolves `null` once compiled, or the failure's message after going back
  to the tier before. The check reads only the programs the scene's
  materials use now, so leaving a tier whose programs failed (three keeps
  those until the material is disposed) succeeds, while a retry of that
  tier still fails; a compile past the check's 15 s timeout is a failure,
  so the hold always ends, with one requested frame.
  `building-view-city-shadows.test.ts` runs the real methods on a minimal
  view.
- **The first frame, the first with a city and the first with a forest wait
  for their shaders**
  ([`first-draw-compile.ts`](./first-draw-compile.ts.md)): the frame callback
  draws nothing while the compile runs, and a queued `atNextFrame` task stays
  queued for the frame the hold ends with. The pane keeps its last picture.
  `measureLight` draws the canvas itself and ends a running hold.
- **Until the view draws, a change of the sky only compiles** (`changeSky`).
  The sky's tables and the environment bake each waited for their own shader
  in the constructor, one after another, before anything was on screen. The
  constructor's aim, a weather or a sun step now start all those compiles at
  once, the hold above waits for them too, and `drawDueSky` draws the sky
  as last set just before the first frame (or `measureLight`, or a
  `suspend` for an AR session). A draw that throws is tried again before the
  next frame; `suspend` only warns about it, so the AR start goes on. Until
  the sky is drawn, the exposure, the sun light and the fog colour are those
  of empty tables: nothing may read them before the first draw. **A new call that changes the sky must go through
  `changeSky`.** Where the globe comes first (`drawsAlone`), the city's
  shaders hold no frame, but the first one waits for the sky's (`skyDraw`, a
  second hold of the same kind): its light is in the globe's first picture.
  `building-view-first-draw.test.ts` runs the real methods.
- `data-sun-steps`: a monotonic counter of sun steps (`finishSunStep`), like
  `data-frames`; the timelapse e2e holds the map renders to it.
- `data-city-shadow-sun-steps`: the sun steps the maps have caught up with,
  written by a frame that deferred no map. It trails `data-sun-steps`
  between a step and that step's frame; the timelapse e2e reads its
  counters only where the two agree, so a step is never counted without its
  maps.
- `BuildingViewOptions.cloudShadow` (`?cloudshadow`, 1 to 3): the shadows of
  the sky's clouds (`atmosphere-rig.ts`). They drift, so a view at rest draws
  a frame every 100 ms; `suspend()` (AR) switches them off, `resume()` on.
- `BuildingViewOptions.waterLook` (`?water`): `still` or `moving` draws the exact
  water near the camera and the fountains' jets (`open-water.ts`), `paint` and
  absent none; `data-water` names it. `renderWater(built, placed, withModels)` hands them
  over. Drawn only where the painted ground is, never in AR. A view at rest draws
  a frame every 33 ms while moving water or a jet is near and in the picture, and
  none for it otherwise.
- `enableShadowCheck()`: the desktop shadow COMPILE CHECK (`?shadowCheck=1`,
  M3d). It turns shadow maps on, makes the view's sun cast and turns the
  tagged casters on. With a city tier on, the city's controller keeps the
  shadow's map size, update policy and pose; the check only holds its
  inputs, and its sun keeps casting after the city tier goes off. three then compiles every lit material with
  `USE_SHADOWMAP` (whatever the object's `receiveShadow`), which is what
  the AR sun shadow does to the same materials in a session no e2e can
  enter. Nothing receives, so the picture is unchanged. The container reads
  `data-shadow-check="on"`, then `"rendered"` once the first shadow map
  exists. The e2e `with shadow maps on (?shadowCheck=1)` in
  `scene-3d.spec.js` asserts that marker, the cells, the buildings, a
  beacon and a clean console. Two mutants turned it red: a cell shader
  broken only under `USE_SHADOWMAP` (0 cell pixels plus a shader error),
  and a sun that never casts (the marker stays `"on"`).
- `addArShadowProps(...)` / `removeArShadowProps(...)`: the pole and the
  shadow plane go into the placed content (`this.content`), so they inherit
  the composed vertical offset like every other object.

## Examples

```ts
const view = new BuildingView({ container });
const stats = view.render(meshFromWorker);
```

## Tests

There is no `building-view.test.ts`: its only subject was `treeConePosition`,
and W6 replaced that with assertions over the real instance matrices in
`mesh-layers.test.ts` — a stronger claim, because they go through the draw path
rather than through a helper it happened to call. The class itself needs a
`WebGLRenderer` and
so cannot be constructed under vitest; the e2e suite exercises it instead. The
geometry it renders is tested in `osm-h3`'s `mesh/buildings.test.ts`
(including the differential triangulation harness against `earcut`) and
`mesh/mesh-orientation.test.ts` (the frame).

`building-view-dispose.test.ts` covers the one part of teardown that can be
reached without a renderer: the **route agent** is freed
through the framework's shared `disposeObject3D`
(`gps-plus-slam-app-framework/visualization/three-dispose`) rather than a
private copy. That helper is NOT equivalent to the copy it replaced — it walks
descendants and frees each material's `.map` texture — so the test pins the
preconditions that make the swap safe (the mesh is a leaf; its material
carries no texture) before it checks the wiring. It also runs the redraws of
the grid, the underground lines and the route on a bare prototype: their held
materials stay alive, every geometry is freed. Over-disposal here
would blacken whatever else sampled a shared texture, and three.js reports
nothing.

The **repaint-on-resize** invariant has two e2e tests, one per caller:
_"repaints after a viewport resize, without waiting for a camera drag"_ and
_"keeps the 3D view painted while the sheet is dragged"_. Both read the drawing
buffer and count non-background pixels, and **neither may touch the camera** —
any pointer interaction repairs the symptom and makes a broken build pass.

The first one also has to **wait for the scene to go quiescent before
resizing**, by polling `toDataURL()` for two identical reads. Without that it is
flaky in the direction that hides the bug: `waitForRefresh` returns when the
status line says "N cells", but the startup terrain load schedules its own frame
through `setTerrain`, and that frame can land after the resize and repaint for a
reason unrelated to `resize()`. This was observed — the test passed once against
unfixed code before the wait was added.

## The terrain height ramp (W24, DEC-R2-25)

`setGroundDebug(enabled)` swaps the ground plane between its normal reflective
material and a height ramp. `height-ramp.ts` owns the colour arithmetic; this
file owns the material swap and when the colours are refreshed.

- **The ramp material is UNLIT (`MeshBasicMaterial`), and that is why it is a
  second material rather than `vertexColors` on the existing one.** A lit
  material multiplies the vertex colour by the incoming light, so the ramp would
  be modulated by exactly the shading it exists to see past — ground in shadow
  would read as low, the precise misreading the layer is here to eliminate.
- **The heights are the mesh's own**, which `ground-geometry.ts` copies from
  the field's grid.
- **The colour attribute is WRITTEN INTO, never replaced.** three keys its
  `WebGLBuffer`s off the attribute object and only frees the attributes a
  geometry still holds at dispose time, so replacing it every terrain load
  abandons ~1.9 MB of VRAM per position change — and since the ramp became the
  default (DEC-R5-4) that would be every user, not only someone who opted into a
  diagnostic.
- **`setTerrain` recolours while the ramp is showing.** The ramp is normalised
  over the field's own range, so a new field is a new range; leaving the old
  colours would show the previous position's relief over this position's ground —
  the half-swapped scene this demo has twice had to engineer away.
- **`setTerrain` hands the city shadows the field's relief and reach**
  (`cityShadows.groundChanged(groundReliefOf(field), reachM)`): the shadow fit's
  city box spans the terrain's lowest and highest ground, not only the
  buildings (`city-shadows.ts.md`; `building-view-city-shadows.test.ts`).
- **The ground plane FOLLOWS the sampled window, and that is what keeps the GLSL
  offset-free.** `setTerrain` positions the plane at the field's `centreEnu`
  (`groundPositionFor`, exported so `far-field.test.ts` can assert the
  relationship rather than restate it). Two consequences, and both are the
  reason it is done this way:
  - **A vertex of the mesh is exactly grid-local**, so the heights are copied
    from the grid without any offset ([`ground-geometry.ts.md`](./ground-geometry.ts.md)).
  - **`heightAt` still speaks the SCENE's frame**, the place the mesh is put
    at. If the two disagreed, each surface would stay smooth while they part
    company by the walked distance.
  - **A failed load moves the plane too, and the earlier reasoning for not doing
    so was wrong.** It said moving a flat plane is invisible — true, and beside
    the point: the plane is FINITE. It reaches the field's `extentM` from its centre
    and stops, so one left behind during a DEM outage stops covering the user as
    soon as they walk past that, leaving them off the edge of the world with no
    ground at all — and the 5 km re-anchor threshold puts that well inside a
    single anchor. `setTerrain` therefore takes the window centre SEPARATELY from
    the field, because the field is `undefined` in exactly that case. Raised in
    review on #269.
  - **Wherever the plane moves, the haze's rim moves with it**
    (`atmosphere.setGroundRim(centre, reachM)` in `moveGroundTo`, with the
    field's reach or the link's `hazerim` when that is nearer, and at the
    origin when the plane is built), so under a veil the plane's
    edge fades into the haze instead of floating against the void.
- **It is a GROUND MODE, not a layer (W6, DEC-R5-4).** It used to be
  `terrainDebug` in `ALL_LAYERS`, applied from the layer set in `main.ts`, with a
  bespoke `layer-order.ts` entry returning 0 and a bespoke "greyed out under No
  ground" rule — four special cases for one entry, which is what finally said it
  did not belong there. `ground-mode.ts` owns it now, and `main.ts` drives it
  from `groundShowsRamp(mode)`.
- **The ramp is a diagnosis, not the look.** The page opens on the painted
  ground (`DEFAULT_GROUND_MODE`); the ramp and the plain ground are one choice
  away, and the e2e asserts the round trip.

## The underground layer

`renderUnderground(outlines)` draws the excluded features as line segments below
the terrain. The outlines arrive **already in ENU**, packed x,y per point by the
worker.

**The geometry and material are built in [`underground-lines.ts`](./underground-lines.ts.md)**,
not here. This view needs a WebGL context to construct, so anything assembled
inside it can only be checked by an e2e — and an e2e can see that lines appeared
without being able to say whether they are transparent, at the right depth, or
whether a node became a tick rather than nothing. Each of those broke once.

**Cleanup is shared by three callers** — `renderUnderground`, `clearScene` and
`dispose` — through one private helper. These lines live outside `this.group`,
so they escape the group teardown; three copies of the same lines is how
one of them ends up missing.

**Why the worker converts.** The ENU frame lives there, as it does for every
other piece of scene geometry, and `recentre` invalidates every ENU coordinate —
so a page-side copy of the frame would go stale exactly when the user moves.

**A FIXED DEPTH, not the feature's real one.** OSM's `layer` is an ordering and
`level` is a storey index; neither is a distance, so deriving metres from them
would be a fabricated elevation. `UNDERGROUND_DEPTH_M` is an honest "this is
underneath".

**Nodes get a vertical tick.** A node has no outline, and "a segment needs two
ends" silently dropped them — from the one view meant to reveal what was
dropped. The corpus fixture's only below-surface feature is exactly such a node,
which is how the gap was found.

**Depth testing is off and `RENDER_ORDER.underground` is above both affordance
layers**, because the lines are drawn below the terrain and would otherwise be
occluded by the very ground they exist to be seen under. The material is also
**transparent**, and that is load-bearing: three draws the opaque list first and
`renderOrder` only sorts within a list, so an opaque line outranked the
affordance slabs in the table while losing to them on screen.

## `setWorld(make)` and the `stencil` option

For the globe around the city ([`world-trial.ts`](./world-trial.ts.md)). `make` gets
the view's renderer, scene, camera, controls and ground and returns a
`WorldDrawer`. Each frame asks it to move the camera before the controls'
update and to draw; when it drew, the view's own render and the ambient
occlusion are left out; after the frame, whoever drew it, `afterFrame` gets
its turn (the fade's picture). While the world draws the city (`drawsAlone`),
the first frames' wait for the city's own shaders does not hold them, only the
wait for the sky's before the first one. It can ask for the next frame, hears a user's gesture,
adds the perf log's `world` section, and is released by `suspend()` and
`dispose()`. Without it every frame is as before. `stencil` gives the
renderer the buffer that the globe's drawing needs. `surroundings`
(`city-surroundings.ts`), `nightStreets` (`night-streets.ts`) and `nightBase`
(`night-base.ts`) are made by
the page, the last two only for a link that asks: the view gives the first
the camera's height and the ground's light each frame, and hands the second the drawn city
and the sun's height. The third gets the sun's and the camera's height and every
new lit material before the haze does, and both lights are off between `suspend()` and
`resume()`. `dispose()` frees all three, once the globe is gone. `hazeAlongView` builds
the rig's haze able to take the mean air density along the line of sight
(`AtmosphereRigOptions.hazeAlongView`), switched off in the view's own
frames; the world view switches it on for the frames under the globe's
haze. Absent, the haze is as before.

## `suspend()` / `resume()` — the desktop renderer while AR runs (M5)

**Hidden but resident.**
The GL context, the compiled programs, the uploaded geometry and every setting
survive; only the loop and the visibility stop. Two live GL contexts on the
phone is the accepted cost, and what buys it is an **instant** return to the map
instead of rebuilding a 2.8 km mesh.

- **The guard is inside `requestFrame`, not at the call sites.** A dozen paths
  reach it — a terrain load landing, a snapshot publishing, a resize, a camera
  change — and a suspended view can still be driven down any of them. Guarding
  the call sites is a list the next one added will not be on.
- **A pending frame is CANCELLED, not merely un-scheduled.** `requestFrame`
  coalesces, so a callback can already be in flight when AR starts; left alone
  it renders the desktop scene once, on the frame after the session began, for
  nothing.
- **`visibility`, never `display`.** A `display: none` canvas has a zero-sized
  box and this class observes its container with a `ResizeObserver`, so hiding
  that way resizes the drawing buffer to 0×0 — and returning from AR finds a
  renderer sized for an element that had no size. Blank pane, no error.
- **`resume()` schedules a frame explicitly**, because the scene is static and
  frames are on demand: nothing else would repaint it, and the pane would stay
  as it was when the session started — which, having been hidden, means blank.
- Both are idempotent, and `resume()` is safe without a prior `suspend()`.

`main.ts` calls them from `startWalking` / `stopWalking`, the two functions both
AR exits already pass through — including the Android back gesture, where
nothing calls `ArMode.dispose()`. `ar-walk-wiring.test.ts` pins that pairing by
location; `building-view-content.test.ts` pins the four invariants above.

## `setNoonLook()`: the calmer light of a high sun

- `options.noonLook` (absent: off) and `setNoonLook(on)`, which runs the last sun
  step again: no rebuild, no shader compile. What it does: `noon-look.ts.md`.
- `setSunAndLight` tells it the sun's height and the map light's weight before the
  sky changes, since the sky's redraw tints the lights again. `finishSunStep`
  sends the sun light, its shadows and the paint's slope light along the lower
  direction; the sky and the street lamps keep the true sun.
- `setTerrain` hands it each new ground, `prepareFrame` the new materials of the
  city and the woods, before the haze patches them.

## `setAmbientOcclusion()`: the ambient occlusion

- `setAmbientOcclusion(on: boolean): boolean` switches the framework's
  `createAmbientOcclusion` (deep import
  `gps-plus-slam-app-framework/visualization/ambient-occlusion`) and
  schedules one frame. Nothing is rebuilt. The view starts with it off
  (`data-ao="off"`); `main.ts` switches it from the store at boot. It
  returns whether the pass flipped, so `main.ts` lists only such a switch in the perf log. Tested in
  `building-view-ground-paint.test.ts` ("BuildingView.setAmbientOcclusion").
- **Only the city's own frames have it.** The globe's frames
  (`setWorld`, `drawsAlone`) are drawn without it, whatever the switch says; the perf log then says
  `ao off`.
- **Every render path of the city's own multiplies it on**: the frame (`requestFrame`) and
  `measureLight`'s reads, so the brightness readout measures the view as
  seen. In the frame it runs AFTER `lastDrawCost` is captured, because
  its own renders reset `renderer.info`, and the cost reported is the
  scene's.
- **Off is today's frame exactly**: no pass runs and nothing is built; the
  pass is built on the first enabled frame. On, the factor is exactly 1
  past the fade window (`AO_FADE`, 700-1400 m of view depth), which ends
  before the nearest the fog ever starts (`FOG_NEAR_M`, 1584 m at the
  shortest render distance), so the fogged distance and the sky keep
  their colour bit for bit. That holds at the shipped haze start; a start
  the light dialog lowers below 1400 m lets the AO reach into the boundary
  fade (a tuning look; the light gates run at the defaults).
- **Display exponent 1** (`AO_DISPLAY_EXPONENT`): the linear factor is
  multiplied straight onto the tone-mapped, sRGB-encoded canvas, so the
  creases read darker than with the framework's default 1 / 2.2, which
  stays unchanged for every other caller. The stronger look was chosen
  side by side on the phone; it is fixed here, and no link or option
  changes it (`building-view-ambient-occlusion.test.ts` pins both).
- `data-ao` ("on" / "off") on the container says how the switch stands.
- `dispose()` frees the pass with the renderer.
- Tests: `building-view-ambient-occlusion.test.ts` (source-level: the
  fade ends before the fog, the draw order, the only importer); the frame itself in
  `playwright-tests/scene-3d.spec.js` ("ambient occlusion", which also
  logs the heat grid's margin with the AO on and off as a reported number).
  The tests that ask about geometry rather than the look boot with `ao=off`:
  the light gates and the buildings-from-beneath test with its sky-only page (the
  AO's second pass slows each software frame past the damping settle wait).

### Measuring the AO's cost on a phone

The e2e runs in software rendering, where the AO adds about 44 % per
frame (645 ms to 930 ms at full resolution, 729 ms at half). That says
nothing about a phone's GPU, so the cost is measured there:

1. Open the branch preview on the Android phone in Chrome and attach the
   desktop DevTools through `chrome://inspect`.
2. Boot the same place twice with the same URL, once as it is (AO on) and
   once with `&ao=off` added. Or switch the "Ambient occlusion" box in the
   light dialog (the Light button); do not tap into the scene, a tap sends
   the NPC walking and changes the frame.
3. **Still view:** record 10 s in the Performance panel without touching
   the screen. The demo draws on demand, so a still view mostly shows the
   last few frames; note their GPU time.
4. **Moving view, the number that matters:** record 10 s while dragging
   the view with one finger in slow, steady strokes, and once more while
   the camera eases out after a fling. Every frame redraws then, so the
   mean frame time and the share of frames over 16.7 ms and 33 ms compare
   directly between AO on and off. The Rendering tab's "Frame rendering
   stats" overlay gives a second reading of the frame rate.
5. Do both at a near view (about 300 m) and a far one (1-2 km, where the
   fade has removed most of the AO but the pass still runs).
6. The status line's "N draws / M tri" is captured before the AO pass on
   purpose, so it reads the same with the AO on and off; the cost shows
   only in the frame times.

## `placeChanged()`

`placeChanged(): void` tells the world around the city that the scene's frame
has moved to another place ([`world-trial.ts`](./world-trial.ts.md)). Without a
world it does nothing.

## `setFarPlane()` — the render-distance dial (r541 Q9/Q10)

A **debug instrument, not a new default.** `FAR_PLANE_M` is unchanged and
`far-field.test.ts` still pins the shipped view; passing `FAR_PLANE_M` restores
it exactly, and the control is inert at 1x.

- `setFarPlane(farPlaneM: number): void` — writes `camera.far`, calls
  `updateProjectionMatrix()`, and moves **both** fog terms. Non-finite or
  non-positive input is ignored rather than applied: the value reaches the
  projection matrix, where a `NaN` renders nothing and raises no error.
- `farPlaneM(): number`: read back from the **camera**.
- `fogNearM(): number` — read back from the **fog**.

**Why the fog moves with it.** `THREE.Fog` is linear and built with
`far = FAR_PLANE_M`, so every fragment past it is already fully fog coloured.
Moving the camera alone draws more geometry and shows the identical image — a
control that reports "nothing changed" about the engine when it is only true of
itself. Not a new discovery: `far-field.test.ts` already asserts the
relationship and calls it "the specific way raising the far plane alone goes
wrong".

**Why the ground plane does NOT move.** Seeing empty scene past its edge is
acceptable (owner decision, 2026-08-21). Seeing **invented** terrain is not, and
widening the plane past the height field is how that happens: `surfaceHeight`
clamps its sample index per axis, so
the edge profile extrudes outward as stripes that read as relief and are
fabricated — finding R2-9, named in `moveGroundTo`. So this method touches the
camera and the fog and nothing else.

**Why the readbacks exist.** The debug readout is painted from them, never from
the slider, so it reports what the projection matrix actually holds. A readout
fed from the requested value would keep saying 24000 while a `setFarPlane` that
had stopped writing the camera did nothing — and the e2e that asserts the text
would pass against it.

**Where the arithmetic lives:** `main.ts`, not here. `render-distance.ts` reads
`FAR_PLANE_M` from this module, so importing it back would be a cycle that
`check:cycles` rejects. `setFarPlane` therefore takes plain metres.

**Tests:** `scene-3d.spec.js`, "the render-distance dial moves the camera AND the
fog, and is inert at 1x". It cannot be a unit test — `BuildingView` constructs a
`WebGLRenderer`, as `building-view-content.test.ts` records.

**Known limits, RAISED to match the boot default (DEC-K2, 2026-08-22).** Both
were derived from the 1x baseline and were acceptable while the dial was a debug
opt-in; once the page booted at 2x they capped the shipped app instead, and the
field ask that raised the default was literally about zooming further out.

- `MAX_CAMERA_DISTANCE_M` 1200 → **2400** — half the boot far plane, because the
  camera is tilted and a limit at the far plane itself would still clip the
  horizon. The map zoom now reaches half the drawn distance rather than a
  quarter. The wheel-dolly path still has no cap.
- `url-state`'s `MAX_DISTANCE_M` 2400 → **4800** — the boot far plane, so a
  far-out view can be shared by link instead of being silently truncated.
- ⚠️ **Both track the DEFAULT multiplier, not the live one.** Turning the dial
  down to 1x leaves each past that far plane, so a fully zoomed-out map can clip
  and a restored link can land on nothing. Accepted deliberately: the recovery
  is visible and immediate (zoom back in, or turn the dial up), whereas a
  silently truncated share link is neither.

## `setArShellMaterial()` also pauses the forests

- The forests' invented trees are off in AR, where they
  would stand in the real street. `setArShellMaterial(material)` calls
  `this.forests?.setAr(material !== undefined)` (`view-forests.ts`: hidden,
  and the forest layer paused, its tiles kept), so the pause rides the held
  shell material, which `render()` re-applies after every rebuild: a refetch
  during AR cannot bring them back, and leaving AR shows them again.
- Pinned by `building-view-content.test.ts` (a source-text test, as the view
  cannot be built in vitest) and `view-forests.test.ts` ("pauses the layer
  in AR").
- The street furniture is held the same way: `showFurniture(this.group, material === undefined)`, under its own
  `cityLayer` flag because the items are mapped. Hidden, its instanced meshes
  are not rendered, so their 80 m cut does not repack in AR.
  `building-view-ar-hold.test.ts` runs the real `setArShellMaterial` on a
  minimal view: a rebuild's new furniture is hidden once the hold is
  re-applied, and shown again on leaving AR.

## `followArUser()` draws only what is within sight in AR

- `followArUser(cameraWorld)` limits the city's instanced meshes to what a
  user at that world position can see (`ar-sight.ts`). `ar-mode.ts` calls it
  every frame before the frame is drawn, so the objects of a rebuild are
  limited before they are first submitted.
- It reads the group's direct children each time it runs, and so does the
  lifting: objects added during a session without a `render()` are limited on
  the next frame and restored on leaving AR. An object taken out of the group
  while limited stays limited; call `liftInstanceSight` on it before using it
  again.
- The position is converted into the city group's frame: AR turns and moves
  the content under another root.
- It does nothing without a held shell material, that is outside a session.
  `setArShellMaterial(undefined)` lifts the limit, and every way out of AR
  runs it, a failed start included.
- `building-view-ar-hold.test.ts` runs both on a minimal view, through
  three's own frustum test.

## `setWeather()`: the live weather on the sky

- `setWeather(look | null)` hands one hour of weather (`weather-look.ts`) to
  `AtmosphereRig.setWeather` and draws one frame; null gives today's sky
  back. The page calls it from the store (`live-weather.ts`), only with
  `weather=live`. `building-view-weather.test.ts` runs the real method on a
  minimal view.

## Land-use tint and scheme ground colours

- The scene sorts its trunk trees and street lamps before each render
  (`repackBeforeRender` of the Osm package), so the one frame a rebuild asks
  for already draws them. A sort in the meshes' own hook comes after three's
  upload and would leave a view at rest without trees.
- `render(mesh)` hands `mesh.groundTint` to a `land-use-tint.ts` control on
  the lit ground material (every build, so a build without one drops it).
- `setLandUseTint(on)` - the `tint` layer switch, a uniform write;
  `setGroundAppearance` also tells the control (the ramp hides the tint).
  `landUseTintShowing()` reports the result.
- `setGroundColours(ground, slope)` - the scheme's ground (sRGB, the material
  colour while no tint is applied) and the slope treatment's linear colours.
- `dispose()` frees the tint's texture before the material.
- `followMeshScheme(scheme, lookWeights)` - the page's colours follow the
  scheme each full mesh was BUILT in (`city-look.ts`): a fixed scheme's
  ground, plates and brightness trim (multiplied into the noon gain on
  buildings and roads only; `RangeError` outside 0.5-2), or the blend's look
  weights. `main.ts` calls it for every full mesh, through the sun
  follower (`sun-follow.ts`). It is the only path that sets the fixed
  scheme's trim.

## The painted ground appearance

- `installLitGroundPatches(material, uniforms)` (exported) puts the lit
  ground's two shader patches on in their one valid order: the slope
  treatment, then the framework's ground paint (`ground-paint.ts`, chained and keyed). The
  paint is last because a keyless hook installed after a keyed patch is
  compiled into a program its key does not describe. The land-use tint,
  applied later, chains on top and extends the key.
- `setGroundAppearance("painted")`: `uSlope` 0, `uPaint` 1, `flatShading`
  off and roughness 1 (smooth and matte). Any other appearance: `uPaint` 0,
  `flatShading` on and roughness `GROUND_ROUGHNESS` (0.42). Flat shading is a
  define, so the material is marked for recompilation only when it flips:
  one more program variant on the first switch, cached by three after that.
- `data-ground-program` on `#scene` (`"<appearance> flat=<true|false>"`) is
  written at construction and on every appearance switch, in the family of
  `data-frame-origin`, so an e2e can see a switch reach the material.
- `setGroundPaintOrigin(origin)`: the first call fixes the session's noise
  plane (`createGroundPaintPlane`) from that origin's ENU frame; every later
  call writes the origin's place in that plane as `uPaintOffset`, so the
  mottle stays on the ground across a re-anchor. `main.ts` calls it once
  after the anchor holder is made and again on every re-anchor.
- **Known limit, accepted: the offset carries no scale.** A re-anchor to
  another latitude builds its ENU frame with that latitude's longitude
  scale (`cos(lat)`), while the paint plane keeps the first frame's, and
  only the offset moves. The same place then gets slightly different paint
  coordinates east-west: about 1 m at 1000 m east of an anchor moved
  5100 m north (at 50.9° N). The paint is a noise texture, not data, so a
  shift of the mottle by a metre far from the camera is invisible and needs
  no scale term; a same-latitude re-anchor has no drift at all.
- The sun step (`finishSunStep`) writes the same unit direction it places
  the light along into `uPaintSunDir`, so the paint's sun term shades slopes
  toward the scene's one sun.
- **Options:** `groundPaint` (the link's `paintoct`, `paintamp`,
  `paintscale`, `paintsun`, read and clamped by `url-state.ts`
  `groundPaintKnobs`) goes through `configureGroundPaint` once at
  construction; each absent field keeps the framework's default.
  `pixelRatioCap` (`url-state.ts` `pixelRatioCap`: the `pr` knob, else 1.5
  on a coarse pointer and 2 on a fine one, with its source; absent:
  `DEFAULT_PIXEL_RATIO_CAP`, 2, as `default`) caps the renderer's pixel
  ratio, which is the smaller of the cap and the device's; the view keeps
  the cap for the perf log. Both are read-only; the wiring
  needs WebGL, so a link with the knobs is exercised in the browser only.
- Tests: `building-view-ground-paint.test.ts` (the order and the key, a
  second install refused, the flags, one version bump per flat-shading flip,
  none between the faceted appearances, the attribute, the offset from the
  first frame across re-anchors, the sun direction).

## The woods governor and the `?perf=1` readout (city objects M2b)

- **Options:** `woodsAuto` (absent: off) lets the library's woods governor
  step the forests down its rung ladder (`forestRung`, through
  `woods-readout.ts` `forestSetting`, which caps the rings at `forestNearM`);
  `forestNearM` (the `forestnear` knob, default `FOREST_NEAR_M`) and
  `forestDensityPerHa` (the `forestdensity` knob, absent: the library's
  default) are the forests' near ring and density; `forestCrowns` (the
  `trees` knob, whose default `main.ts` passes as `"detail"`; the option
  absent: `"plain"`, today's crowns) and `forestDetailM` (the
  `treedetail` knob, default `FOREST_DETAIL_M`) pick the crown set and the
  detail set's close radius; `perfReadout` (absent: hidden) mounts the frame
  readout, a `data-testid="perf-readout"` line over the pane's top-left
  corner, removed by `dispose()`. It and the `?stats` panel start just below
  the command bar (`--hud-bar-h`), because the bar covers the pane's top strip. `main.ts` reads both from the link
  (`woods-readout.ts` `readWoodsKnobs`). `cameraDamping` (absent: on) is
  `MapControls.enableDamping`; only the browser suite's read-only
  `?damping=off` (`url-state.ts` `cameraDampingEnabled`) turns it off, so a
  drag stops where the pointer does instead of easing on for about 160
  software-rendered repaints.
- **Chained frames only.** This view draws on demand, so `requestFrame`
  records whether it was called from within the frame callback (a drag's
  damping through the controls' `change`, a walk), and only such a frame's
  interval is measured. The first frame of a burst follows an idle pause and
  measures nothing; without this every phone would read its pauses as slow
  frames and thin its forests. With the globe a frame after one the globe took
  part in (`globeTookPart`) measures nothing for the governor either: a slow
  globe must not cost the city its trees. The perf log gets the real flag and
  counts the frame as unjudged.
  `building-view-woods-meter.test.ts` runs the real methods.
- **Order in the frame:** the governor is fed BEFORE the render, and a rung
  it just moved is handed to the forest renderer then (`setRung`), so the
  frame that crossed the line already draws fewer trees; an unchanged rung
  is never re-applied. The forests live outside the rebuilt city group, so a
  refetch keeps the rung. The readout is written AFTER the render, with this
  frame's draws and triangles.
- **After the first load:** `startWoodsOver()` starts the governor over at
  the next frame, so the load's slow frames thin nothing afterwards.
  `boot-orbit.ts` (`startWoodsOverAfterLoad`) calls it once, when the city is
  whole and its forests are drawn. It returns true when the forests are
  thinned; only then does the caller ask for that frame with `repaint()`, as
  the page may be at rest. A boot that fails never calls it, and the governor
  then keeps what it learnt.
- **Trees still to sort:** the forests ask for one more frame
  (`requestFrame`) while trees near the eye wait for their crown, so a view
  that comes to rest ends with the right crowns.
- **The forests** (`view-forests.ts`): `attachForests(frame, farM)` creates
  them under the content root once the scene anchor exists, the far trees
  drawn out to `farM` from the eye (the `forestfar` knob), and returns the
  drawer the page's forest layer (osm-h3's `createForestLayer`) drives;
  `bindForestLayer(layer, enabled)` hands the view the layer (AR pause, perf
  block) and the switch; `drawFrame` hands the renderer the eye each frame;
  `forestTreesDrawn()` is the cached count the readout, the perf log and the
  status line show; `repaint()` asks for one frame when a tile lands;
  `dispose()` frees them.
- **Desktop:** auto is off, so the rung stays 0; the readout still shows the
  measured frame time and p95.
- **The perf log** (`perf-log.ts`, `perf-log-panel.ts`): with `perfReadout`
  the view also creates a bounded frame recorder, hands it to the woods meter
  (every frame and rung change, with its setting, reach it), hands it each frame's draws and
  triangles right after the scene's render (`drawn`, the same capture as the
  readout's, before the AO's renders reset the counters), and mounts a file
  export button (`data-testid="perf-log-export"`, "Share perf log" on a
  coarse-pointer device with file sharing, "Download perf log" otherwise)
  under the readout. A click builds the report from the recorder, the
  governor's state and the rung's setting, whether the governor may thin (`woodsAuto`, the knobs'
  `auto`), the readout line, the last draw cost, the forest trees drawn
  (`inventedTrees`), the device (canvas, WebGL context), the eighteen query
  knobs, the `ground` section (`perf-log.ts` `groundPerfSection`: the
  displacement and appearance, the paint uniforms' values, whether the AO
  pass runs (`ao.enabled`, as `data-ao`), the pixel ratio with the cap and
  its source, and each switch of the ground or the AO since boot with its
  time and the whole state after it, from `noteGroundSwitch()`, which
  `main.ts` calls once per picker change and once per change of the light
  dialog's AO box that flipped the pass drawn (`setAmbientOcclusion` returns
  whether it did) (not at boot, and not from the setters, so a switch of
  both axes is one entry), so the session's timeline stays attributable to
  the ground and AO each frame ran), the `orbit` section once an orbit started (`orbitPerfSection`: its start, cue and end on the frames' clock, so a reader takes exactly the turn's intervals) and the `forests` section (`forest-perf.ts`), and hands it off
  as `YYYY-MM-DD-HHMM-osmdemo-perf-log-<id>.json`. Without `perfReadout`
  neither exists, so nothing is recorded. `dispose()` removes the button.
- Tested: the numbers in `woods-readout.test.ts`; the readout's absence in
  `playwright-tests/scene-3d.spec.js` and its presence and frame time in
  `playwright-tests/woods-perf.spec.js` ("the woods governor's frame readout"), and the downloaded log in the same describe.

### The view keys: `setViewAngles()` and `startOrbit()`

- `setViewAngles({ yawDeg?, pitchDeg? })` turns the camera to a heading
  (where it looks, 0 north, 90 east) and a tilt below the horizon, keeping
  the target and distance; an angle left out keeps the camera's own.
  `main.ts` calls it once at boot with `cyaw`/`cpitch`
  (`url-state.ts` `parseCameraAngles`), after `lookAtFrom` restored the
  target. The angle maths is `camera-angles.ts`.
- `startOrbit(seconds)` turns the camera round its target at
  `ORBIT_DEG_PER_S` (6, a turn a minute), keeping tilt, distance and target,
  and ends on the exact offset it began with. `drawFrame` moves the camera
  (`advanceOrbit`) before `controls.update()` and asks for the next frame
  from inside the frame, so the orbit's frames are CHAINED: the woods
  governor and the perf recorder time them as they time a drag, and an
  untouched `perf=1` page holds frame intervals. The first frame starts the
  clock and draws the start view; it stops on its own like the walk. A
  drag, pinch or wheel (the controls' `start`) stops it where the camera
  is, and so do `lookAtFrom` (a map zoom) and `recentre`: each hands the
  camera to the view the user asked for. It starts only from the wait
  `markOrbitWaiting()` set, once; any other call does nothing.
- `startOrbit(seconds, cue)` also runs `cue.run()` once, in the first frame
  `cue.atS` seconds into the turn, before that frame's render; never past
  the turn's end or after the orbit stopped. `main.ts` passes
  `groundswitch`'s switch to `cpu-painted` (a picker change through the
  store, so the perf log lists it), so the first switch's frame, the
  painted program's compile, is timed among the orbit's frames.
- **The start condition** (`main.ts`, `orbit=<seconds>`, through
  `boot-orbit.ts` and `forest-settled.ts`): once the boot has landed, a
  full city mesh is drawn (a boot whose first build failed resolves without
  one, and the orbit keeps waiting until a later build draws it) and the
  forests are drawn for the view the link opened
  (`data-forests` reads `ready` with tiles held or none pending, or `off`),
  so the sample times the drawing of a loaded view rather than the boot's
  load or the tiles arriving. With the forests off the drawn city alone
  holds it. A `ready` with nothing drawn, every tile waiting for a cell to
  load, does not start it. Tiles the near ring asks for as the eye moves
  still land during it.
- `markOrbitWaiting()` shows `data-orbit="waiting"` from boot until the
  orbit starts, so a probe tells a wait (also one that never ends) from a
  link without an orbit (no attribute). A drag, a map zoom or a recentre
  while it waits cancels it: `data-orbit` reads `stopped` and the queued
  start does nothing, so the orbit never starts under a user who took the
  camera (say a map click after a failed first build). The boot itself
  calls neither between the wait and the start: the link's own camera
  target (`lookAtFrom` in `main.ts`) is applied before the wait begins.
- **Why the orbit's state stays in the view, not the store:** it is a
  per-frame camera animation and a measurement aid that only `?orbit=`
  links start; nothing in the app reads it back. Its readers are probes
  (`data-orbit`) and the perf log's `orbit` section, both diagnostics of
  this view, like the recorder and `groundChanges` beside it. Its drivers
  (the boot wait, the controls' `start`, a zoom or recentre) all land in
  this view's own methods, and a store round trip would put a dispatch
  in every frame that turns the camera.
- Observables on the container: `data-orbit` (`waiting`, `running`,
  `done`, or `stopped` by the user) and `data-camera-angles`, the drawn view's "yaw
  pitch" to one decimal (north written `0.0`), rewritten every frame.
- Tested: `building-view-camera-angles.test.ts` (through the prototype on
  a stand-in camera and controls) and `playwright-tests/woods-perf.spec.js`
  ("orbit=5 with a pinned heading and tilt fills the perf log's intervals
  hands off", which also checks the orbit waits for the city build with the
  forests off; "groundswitch=3 switches the ground to painted while the
  orbit runs, and the log marks it"; "orbit waits for the city and drawn forests, and a drag
  stops it", with the forests on).

### Measuring the woods on a phone

Open the branch preview's OsmDemo at the place, with `&perf=1` added, drag
and orbit for some seconds, then read the line: `frame` (smoothed
counted-frame ms), `p95` (last 10 s), `forests rung N (mode)` with the rung's
setting (near radius, stand-in density, share), the invented trees drawn,
draws and triangles. Repeat with `&woodsauto=off` for the full forests,
with `&forestdensity=`, `&forestnear=` and `&forestfar=` to try another
density, near ring or far edge, with `&trees=plain` for the plain crowns (and `&treedetail=` for the
default detail crowns' radius), and with `&treeform=crown` for the form without trunks. After each run, tap "Share perf
log" (or "Download perf log" on desktop) to save the file: it holds the newest
3000 frame intervals, 1000 bursts with their draw cost and 500 rung changes
(it says how many older ones were dropped, and whether it is still whole
enough to replay), the device and the knobs, and no location.

### Measuring a sun step on a phone

Open the time-of-day blend with `&perf=1` (for example with
`&timelapse=60`, or by dragging the time slider), let the sun move for some
seconds, then tap "Share perf log" (or "Download perf log"). Its `== Sun steps ==` section splits
each step into the GPU wait before it (the frames still drawing) and the
step itself, separately for sun-only steps and for steps whose visibility
changed and rebuilt every sky table.

## The time-of-day blend: `setLookWeights()`

`setLookWeights(lookWeights | undefined)` draws a time-of-day build at the
given look weights (normalised, `look-choice.ts`). The view holds no look
state of its own: the gain, the trim, the weights, the shared mix and the
plates' colour live in its `CityLook` (`city-look.ts`), and `render` draws
the city only through it, so the tests of that module test what the view
runs:

- the trim weights (`mixedPageLook`) go to the shared look mix the building
  and road materials read (the trims are folded into the weights; the
  material trim is `followMeshScheme`'s alone);
- the land-use tint, the trees (`setTreeLookWeights`), the drawn plates and
  the ground colours follow the same weights;
- `undefined` leaves the blend; `followMeshScheme` then sets the fixed
  scheme's ground colours and trim.

A layer is drawn by the look mix only while the drawn mesh was built as the
blend AND weights are set; a fixed build never sees the mix.

## `noteLoad()` and `loadDrawn()`: the perf log's `load` section

`noteLoad(patch)` merges the page's load marks (`perf-log.ts` `LoadMarks`):
whether the ring is on, the ring's cells, the worker's memory and its step times
(these the export writes as a section of their own, `workerTimes`).
`loadDrawn("centre" | "ring")` says the centre's first full mesh, or the
settled ring's, has reached the view; it asks for a frame, and the first
frame drawn after it stamps the time (`performance.now()` after the render)
and that frame's draws and triangles, so both describe the picture as drawn
rather than the moment its data arrived. The first frame with a building in it
stamps `firstBuildingAtMs` the same way. A frame that shows the globe without
the city stamps none of them. The export adds `loadPerfSection(marks,
readHeapMemory(performance))` as the `load` section, with or without the
ring (only with `perf=1`, like every section).
