# `src/main.ts`

## Purpose

App shell — builds the store, the pipeline and the views, and wires them
together.

## Public API

None. Entry point only, loaded by `index.html`.

## Invariants & assumptions

- `main()` first installs the framework's page-wide [`guardSlidersIn(document)`](../../GpsPlusSlamJs_AppFramework/src/utils/slider-scroll-guard.ts.md): a vertical swipe that starts on
  any slider (the page's own, the light dialog's and the AR compass control's,
  built at runtime) scrolls instead of editing it (owner report 2026-09-30).
  Held to it by the root `tests/repo-config/slider-pages-load-the-guard.test.js`.
- Before anything reads the address, `main()` awaits `visitorCity`
  (`visitor-start.ts`, at most 1.5 s) and writes the city into the address
  when that names no place.
- **Deliberately thin.** Everything that can be wrong in an interesting way is
  in `demo-pipeline.ts` (data), `refresh-cycle.ts` (the async cycle and its two
  failure kinds), `osm-store.ts` (shared state) and `heat-colours.ts`, all pure
  and tested. When the demo misbehaves, the question should be answerable
  without reading this file.
- **Every async action is a `*-cycle.ts` module, and none of them is inline
  here.** `refresh-cycle.ts`, `terrain-cycle.ts`, `explain-cycle.ts`,
  `geo-event-cycle.ts` and `agent-cycle.ts`. This file cannot be unit-tested, so
  an action left as a closure in it is an action with no test — which is what the
  geo-event was until W0, and it had a busy state, a label, a failure path and a
  missing republish, none of them covered. A **new async action belongs in a new
  cycle module**, not here.
- **Two picks order the agent, and only one of them is purely an order**
  (DEC-R11-17, then DEC-R13-6).
  - **Open ground** is a PLACE rather than a thing, so it has no panel to open
    and orders the agent instead. It takes no meaning away from a click that
    already had one — every finer claim still wins, and a click on a building
    resolves to nothing at all.
  - **A cell now does BOTH** (stage 3, DEC-R13-6): it opens the details panel
    AND sends the agent to the cell centre. Before that, a cell hit stopped at
    the store, so wherever the grid was drawn the agent could not be ordered —
    masked only by the grid being off by default and covering ~326 m, and a real
    blocker the moment coverage grows.
    - **Accepted cost, stated:** every inspection click also moves the agent and
      re-plans the route. The escape hatch, if a session finds that annoying, is
      the modifier split DEC-R13-6 rejected — it was rejected for hiding
      inspection behind a gesture touch does not have.
    - POI markers and regions still only dispatch to the store.
  - **Both orders go through ONE `latestOnly` channel**, which is why
    `orderAgent` takes a `LatLng` rather than a `ScenePoint`: a cell click and a
    ground click are the same intent and must supersede each other, and the cell
    branch already knows a position rather than having to invent scene
    coordinates for the function to convert straight back.
  - `orderAgentTo` is a **forward reference** assigned after the worker client
    and the anchor exist, like `reportFatal`. The pick handler is declared with
    the view, which is built before both.
  - The scene→ENU→lat/lng conversion happens HERE, not in `pick.ts`: the frame
    lives next to the anchor and is re-taken on a teleport, so a second copy in a
    pure module would go stale exactly when the user moves.
- **The AR auto-elevation dep is assembled here, and only here.** The URL kill
  switch (`autoElevationEnabled(window.location.search)`, read at each AR
  entry) decides whether `startArMode` gets the `autoElevation` group at all —
  absence IS the off state (`ar-mode.ts.md`). Its `terrainHeightM` reuses
  `terrainReadout`'s two gates verbatim (field exists + field matches AR's
  datum), so the estimator and the HUD's terrain line can never disagree about
  when the DEM is usable; `terrain` and `arUndulationM` are read per call from
  the same closure pattern as `liveMeasurements`.
- **The AR sun shadow switch is read here** (`sunShadowEnabled(window.location.search)`,
  `?sunShadow=1`), at each AR entry like the
  auto-elevation switch above, and passed as `startArMode`'s `sunShadow`.
  It is OFF unless asked for; the prototype also needs the auto-elevation
  group, so `?autoElevation=off` leaves it waiting for a floor.
- **The desktop shadow compile check is switched here**
  (`shadowCheckEnabled`, `?shadowCheck=1`, M3d): once, right after the
  view is built, `buildingView.enableShadowCheck()`. It is a read-only
  diagnostic for the e2e and is off unless asked for.
- **The REAL SUN is booted and stepped here.**
  The sun clock (`sun-clock.ts`) starts from the start position, before the
  view exists (`BuildingView`'s `initialSun`, so the sky is built once):
  the viewer's today (DEC-SUN-14) at the 20° afternoon sun (DEC-SUN-13), or
  the read-only `?date=` / `?time=` test pins, never written back
  (DEC-R12-5). The controls are the `#sun-group` section of the settings
  drawer ("Sun and time", before "View and debug"; it was a header block
  until the command bar), and holds the date, the `#sun-time` slider (civil dawn to civil dusk, linear
  in time, 0…1000, DEC-SUN-15; sampled with `throttle` to one sun move per
  50 ms while dragged, because each move re-renders and reads back the sky)
  and the readout. Keys: t/T step the day's
  stops. The `#sun-date`
  input picks any date keeping the phase; its own ↑/↓ step a day or a month,
  so it keeps focus while edited and hands it back on Enter or Escape (the
  hotkeys ignore keys typed into inputs). No day or month KEYS: four more
  rows in the shortcut list covered the map's own controls at phone width
  (`map-and-cells.spec.js`). `#sun-readout` shows
  labelled APPARENT SOLAR time, without the date. A re-anchor relocates the
  sun keeping its phase.
- **The light dialog** (`light-dialog.ts`) is opened by
  the `#light-open` button in `#sun-group` and by the `l` hotkey. The
  settings are read from `?light=` once at boot, against the colour scheme's
  own light (`lightDefaultsFor`: urban opens with its veil and EV -2 when
  the link does not say otherwise), and applied only when they differ from
  the shipped look. A scheme switch moves the dialog onto the new scheme's
  defaults (`setDefaults`), and the link is written against them. Every
  change goes to
  `buildingView.setLightSettings` and, sampled at 400 ms like the camera,
  to `writeLight` (browsers refuse `replaceState` past a rate a drag
  reaches). The sliders name the light the view draws
  (`sunFollow.viewLight`), which at a low sun is not the one held for the
  link: a sun move repaints them and refreshes the brightness. Copy leads
  with the held light, the one the link states, and names the drawn one after
  it where they differ (`describeLightCopy`). Its margin check
  refuses while the heat grid is still building (`buildGrid.busy`) and
  names the ground mode. Copy carries the settings, the sun's date and
  solar clock, and the page URL with the sun pinned in
  (`sunPinnedHref`), so the pick is reproduced at the same sun; a failed
  copy goes to the toast. The dialog is created before `moveSun`, which
  refreshes it, so no sun move can reach it undefined.
- **The ambient occlusion** is on by default. The light dialog's
  `#light-ao` box dispatches `ambientOcclusionChanged`; a store
  subscription calls `buildingView.setAmbientOcclusion`, which redraws one
  frame and rebuilds nothing. **`?ao=off`** seeds the store off at boot: a
  read-only boot override like `?roofs=off`, never written back, and not
  part of `?light=`. The AR session never draws through it (its own
  renderer; `BuildingView` is suspended), and neither do the globe's frames.
  So `index.html` hides the box, and the render-distance slider with it, while
  `data-world` says that the globe loads or draws; both are there when it
  failed and with `world=off`.
- **The building shadows** are on by default, in the device class's tier. **`?cityShadows=`** seeds the store's choice at boot
  (`parseCityShadows`: `1` or `on` for `auto`, a tier, or `off`; an unknown
  value warns once and opens that default).
  `followCityShadows` (`city-shadows.ts`) calls `buildingView.setCityShadows`
  with `selectEffectiveShadowTier` for the device class (a coarse pointer is
  a phone, as for the woods governor), only when that tier changes: a
  timelapse dispatches every frame, also while the switch compiles, and an
  echo of the old tier then would undo the switch. The boot tier is set
  with no link check, because the city's materials do not exist yet; a
  tier whose programs failed can still be switched off. The light dialog's
  "Building shadows" switch turns on the link's tier when it named one (a
  forced tier for testing), else `auto`; it is unavailable (and unchecked)
  where `auto` gives `off` on this device class. Its `onChange` lets the
  view switch first (`switchCityShadows`, frames held over the recompile)
  and dispatches `cityShadowsChanged` only once the programs linked, so the
  store never holds a choice the view could not draw; a failure rejects
  with the view's message, which the dialog reports. The switch's pending
  state is the dialog's transient UI, not store state: nothing but the
  switch itself reads it.
- **A RE-ANCHOR clears the route; an ordinary publish does not.** Every point on
  the drawn polyline is expressed in the scene's ENU frame, and round 5B's whole
  guarantee is that an ordinary step leaves that frame alone. So the route
  survives a walk across the map and is taken down exactly when its coordinates
  stop meaning anything — which is also when the agent, standing where the user
  _was_, is in the wrong city.
- **A control's element may be looked up far from where its behaviour is
  wired.** `geoEventButton` is fetched with the other controls but wired below
  `refresh`, which it needs. The docstring at the lookup says where to look.
- **The scene anchor is advanced ONCE per position change, at the top of the
  position subscriber, before anything reads it.** Three consumers of the frame
  hang off that subscriber — the camera pivot, the terrain load and the refresh —
  and the refresh runs last, so while it owned the decision the other two used
  the OUTGOING anchor whenever it moved: after a Cologne→Tokyo pick the camera
  pivoted ~9 000 km from the scene it was looking at. `createAnchorHolder` makes
  it one value everything reads; see `scene-anchor.ts.md`.
- **`#scene` carries `data-routing` while a route is being planned**, which
  `index.html` turns into `cursor: progress`. The element that was "pressed" is
  the canvas — there is no button to relabel — and the wait is real: "no route"
  is the SLOWEST reply, because the search must exhaust its frontier to know,
  which is what every mis-click across a wall does.
- **`#scene` carries `data-frame-origin` and `data-ground-centre` for the e2e.**
  "The scene does not jump" has no other machine-readable definition here: a
  canvas diff cannot supply one, because the user moved so the picture MUST
  change, and an identical-pixels assertion would also pass for a scene that had
  stopped drawing. The frame origin must be unchanged across a step; the ground
  centre must follow the user, which is the counterweight that stops "nothing
  moved" passing for "nothing is sampled where you are". `data-*` rather than a
  `window` global, matching `data-state` on the locate button and
  `data-busy` on the bar's settings button. `data-ground-reach` is how far the
  ground goes from that centre, metres: 5568 with the far ground, 2400 where it
  could not be had.
  - **The e2e that reads these must not pin a map pixel** (J2, 2026-08-22).
    Both scene-frame tests walked the user by clicking `#map` at a hard-coded
    `(60, 60)`, which only works while that pixel is bare map. Leaflet holds the
    map's CENTRE, so anything that changes the header's height re-frames the
    view — the header growing ~7 px slid a region under that pixel, region paths
    call `stopPropagation`, and the walk silently never happened. `fixtures.js`'s
    `walkByMapClick` now hit-tests for a click point instead; the same trap took
    a cell-panel test with it.
- **The views are subscribers, not callees.** Since the round-1 store migration
  (2026-07-29, DEC-4) nothing here decides who draws first: `main.ts` dispatches
  intent, and each view redraws when the state it reads changes. It still owns
  the view OBJECTS — the views themselves never import the store, so they stay
  testable without one.
- **Each view draws inside its own guard.** `renderSafely` wraps every draw, so a
  three.js failure reports itself as a 3D-view failure rather than blanking a
  correct map, and cannot stop the next subscriber from running. See
  `refresh-cycle.ts.md` for why the two failure kinds are not interchangeable.
- **Whatever stands on the ground follows it in `takeGround`:** the forests, the
  quest marks and the cell grid, whose heights are fixed when it is built.
  Heights can come long after the snapshot (with the houses, with a neighbour
  cell, from a better source), and no new snapshot comes with them. Only the
  city is left to the caller, which draws it in the same turn. Pinned in
  `map-and-cells.spec.js` ("builds the 3D grid again on heights...").
- **Mesh counters live here, not in the store.** `volumes` / `triangles` /
  `guessed building heights` are properties of the DRAW, not of the scored data;
  the store holds what was scored. The label says **building** deliberately —
  read as bare "guessed heights" it was taken for terrain relief (finding M13).
  Since W11 the status line carries actual terrain relief as a separate number,
  which makes the distinction more important rather than less.
- **The rule-table TIER is displayed.** A demo silently running on the
  checked-in snapshot looks identical to one running on the live sheet, and they
  are different claims about what is being judged.
- **OPFS where available, memory otherwise.** A cached res-7 tile is tens of MB
  and refetching on every reload would abuse donated infrastructure — but the
  demo must still start in a browser without OPFS rather than refusing to.
- **Errors are shown, never swallowed.** A silent failure here looks exactly
  like "there is no data at this location", which is the one message that would
  send someone debugging the wrong layer.
- **Clicking the map moves the user**, which is how a walk is simulated without
  a phone; crossing a res-11 boundary is what exercises the chunk cache.
- **`?lat=&lng=` overrides the start position.** Useful on its own — pointing the
  demo at a place you know is the whole point of it — and it is what lets the
  e2e suite stand exactly on top of the checked-in fixture. Both parameters are
  required together, because half an override would mix a URL latitude with a
  default longitude and land somewhere nobody asked for.
- **A PICKER choice is a declared place change; everything else is travel**
  (DEC-R12-6/8). The picker dispatches `placeChanged`, which clears the snapshot
  and the geo-event, so the scene stops asserting a city the user has left rather
  than drawing it for the 20–30 s the next Overpass fetch takes. A map click, a
  GPS fix and a simulated walk keep dispatching `positionChanged`, which keeps
  both — blanking a scene that is about to be mostly identical is the cost the
  held parts exist to avoid. The `placeChangeDeclared` flag stays demo-local
  and now only carries the ANCHORING half of the same intent.
- **The URL has exactly TWO writers, one per fact, and each preserves the
  other's keys** (DEC-R12-5, then DEC-R13-7; `url-state.ts`).
  - **Where the user IS** — written in one place, the `view.position`
    subscriber, because that is where the picker, the map click and the locate
    button converge. Writing at each call site would let a site jump be
    overwritten by the coordinates of the same jump. The picker's id rides along
    in `declaredSiteId`, read and cleared beside `placeChangeDeclared`, so a
    named place writes `?site=` and travel writes `?lat=&lng=`.
  - **Where the CAMERA is looking** — `writeCameraView`, fed by
    `BuildingView.onCameraMove` and sampled through `throttle.ts`. A viewpoint
    and a position are different facts, so one writer cannot describe both.
  - **WHY TWO WRITERS ARE SAFE HERE, when one was the rule before.** Both go
    through `history.replaceState`, so whichever runs last decides the whole
    query — they do not conflict only because each `*Query` function preserves
    the keys it does not own, and because `browserPlaceUrl.search` is a LIVE
    getter, so the second writer reads what the first just wrote. Break either
    of those and a shared link starts losing `?site=` intermittently.
  - **Nothing is written at boot for a bare `/`** — it stays bare until the user
    actually moves. A URL that already carries a camera target is the exception:
    restoring it calls `controls.update()`, which fires `change`, which
    schedules one camera write. That write is a no-op against an unchanged
    query, which is why `cameraQuery` updates its keys in place rather than
    deleting and re-appending them.

- **The command bar and its panels** (`hud-panels.ts`). The header is gone:
  `#command-bar` floats over both panes with the place, the category, the
  `cells` switch, the quests, the sun chip, the info button and the settings
  button. `attachHudPanels` owns three panels (`settings` = `#settings-drawer`,
  `info` = `#info-panel` holding `#status`, `sun` = `#sun-pop` with the quick
  sun slider); at most one is open, none at boot, none stored. Escape closes
  the open one and focus returns to its opener; opening moves focus into the
  panel. The light dialog stacks over the drawer and answers its own Escape
  first. It is the top layer of the drawer's place, so any panel change
  (another panel opening, the drawer closing) closes it, and opening it closes
  the info and sun popovers that share its corner: two layers never stack
  half-hidden. `attachBusyMark` keeps `data-busy` on `#settings-open` while a
  drawer switch is applying, and a map refresh sets the same mark on
  `#info-open` (the status line lives behind it), so both waits stay visible
  with their panel closed. Errors toast; nothing here opens a
  panel on its own.
- **`#sun-time` is the canonical sun slider.** `#sun-time-quick` in the sun
  popover mirrors it: `showSunControl` paints both and the chip's
  `#sun-chip-time`, and the quick slider's input copies its value into
  `#sun-time` before moving the sun, so there is one source of truth.
- **The city-look controls are folded.** The colour scheme (with its
  status), the furniture switch, the invented roofs and the zebras (each with
  its status) sit in the "City look" section of `layer-toggles.ts`, which
  starts folded; `main.ts` hands the non-layer ones in through
  `extrasBefore.look` / `extrasAfter.look`. The boot overrides below are
  unchanged.
- **`?furniture=off`** boots the street furniture layer off
  (`initialLayers`); a read-only boot override like `?roofs=off`. The status
  line counts the built lamps and bollards as `N furniture`.
- **The fog around the city:** `?cityhaze=` (`surroundingsAtBoot`, `m4` without the
  key) makes the `CitySurroundings` that the view and the globe are given and that
  `drawCity` hands the placed city.
- **Two trials of the light at night, off without their keys:** `?streetlight=`
  (`streetLightAtBoot`) makes the `NightStreets` for the view and sends
  `nightStreets` with every build request; `?nightbase=` (`nightBaseAtBoot`) makes
  the `NightBase` for the view and the globe.
- **The time of year:** `createCitySeason` (`city-season.ts`) for the view and the
  globe, unless `?without=season`. It reads the store's sun and, with `?weather=live`,
  the same weather source as the sky.
- **The woods governor knobs:** `?woodsauto=off`, `?treeform=` and
  `?perf=1`, read once by `readWoodsKnobs` (`woods-readout.ts`) with whether
  the pointer is coarse; auto and perf go to `BuildingView`, the tree form
  into the render context. Read-only boot overrides with no app control.
  Once the first load has settled, `main.ts` starts the governor over
  (`boot-orbit.ts` `startWoodsOverAfterLoad`), so a slow load
  does not leave a fast phone with thinned forests.
- **The ground at boot:** `?ground=<mode>` seeds the store's
  `initialGroundMode` through `groundModeAtBoot` (`url-state.ts`), hidden
  modes included; an unknown name boots the default with one
  `console.warn`. The painted ground's knobs (`?paintoct`, `?paintamp`,
  `?paintscale`, `?paintsun`) and the pixel ratio cap (`?pr`, else by the
  primary pointer, the same `(pointer: coarse)` read the woods governor
  takes) go to `BuildingView` as `groundPaint` and `pixelRatioCap`. All read once, never
  written; the picker changes the mode, never the link. A change of the
  picker also calls `noteGroundSwitch()` once, after both axes are set, so
  the perf log lists it as one switch; the boot's own `applyGroundMode` does
  not, as no frame ran another ground before it. A change of the store's AO
  switch after boot (the light dialog's box) calls it too when the pass
  flipped (`setAmbientOcclusion` says so), so the log's frames say which ran without the AO pass; the boot's
  own setting does not.
- **The zebras and pedestrian areas:** `?markings=off` boots them off
  (read-only, like the roofs); the switch is `attachBuildChoiceSwitch` on
  `#markings`, dispatching `markingsChanged`; the switch itself rebuilds on
  every change of the store's choice, the refresh cycle reads it at post
  time; the switch is ended by `meshDrawn(mesh.markings)` and reverted by
  `failed(failedBuild.markings)`. Like the other two build switches it ends
  only once no cell is owed (`wholeCityPart`), because the cells around the
  user are rebuilt after the user's own. A call for a cell that gets no answer
  ends the wait too, its choice kept. Not read by the agent cycle: paint is no
  obstacle.
- **The invented roofs:**
  - **`?roofs=off`** boots with them off. A read-only boot override: nothing
    writes it back (see `url-state.ts`).
  - **The switch** is `attachInventedRoofsSwitch` on `#invented-roofs`: a
    toggle dispatches `inventedRoofsChanged`; the switch's own store
    subscription shows it and refreshes, which rebuilds because the flag is a build choice in the
    worker's key. The refresh cycle and the agent cycle read it at post time,
    AR included; the echo of the whole city ends the switch, `onBuildFailed` reverts
    its own failed build.
  - **The status line** counts the invented roofs beside the guessed heights,
    and names the buildings simplified or left out when there are some
    (`fallback-note.ts`): one building that could not be built no longer
    fails the city, so this is where a viewer learns of it.

- **The colour scheme**:
  - **`?scheme=<name>`** boots in that scheme through `resolveColourScheme`
    (an unknown name opens the default with one console warning). The link
    then always names the scheme the page shows: `writeScheme(schemeLinkValue(...))`
    runs once at boot, so the default's own name or an unknown one leaves the
    link at once, and again on every switch (the default writes no
    parameter). Like every writer it goes through `history.replaceState`.
  - **The switch** is `attachColourSchemeSwitch` on `#colour-scheme`: a
    choice dispatches `colourSchemeChanged`; a plain store subscription
    shows it, writes the link and runs an ordinary `refresh()`, which
    rebuilds because the scheme is a build choice in the worker's key.
    `schemeSwitch.meshDrawn` is called with the scheme the parts echo once
    the whole city is built in it, which ends "Applying...".
  - **Failures:** `onBuildFailed` passes a failed city build's scheme to
    `schemeSwitch.failed(name)` (only that scheme's own failure reverts the
    select), and `onDataFailed` calls `failed()` on the three build switches
    when a refresh got no data, which ends the wait and keeps the choice. A
    notice of another flow (a refused location, the terrain, the grid) ends
    none: the rebuild goes on, and the switch waits for it.
  - **Error notices** go to the toast through `showError`, also those of the
    forests and the light dialog, filtered by
    [`error-notices.ts`](error-notices.ts.md): a view or a grid that fails at
    every pass of a run is told once, and once the worker died its message is
    the only one. A failed terrain upgrade says that the finer ground is
    missing, because the ground on screen stays. Ground heights that did not
    come after the last further try are told once
    (`HEIGHTS_MISSING_NOTICE`), during an AR session in its own toast too, as
    the page's is not visible there.
  - **AR always builds its own scheme**: the refresh cycle's
    `colourScheme` getter answers `AR_COLOUR_SCHEME` while
    `arSession` is set, and `schemeSwitch.setArActive` disables the select
    with its reason, so neither the choice nor the link changes in AR.
  - **The drawn city:** the page holds a `HeldCity` (`held-city.ts`) and sends
    the keys of its parts with every request (`drawn: () => drawnKeys(city)`),
    so a dropped reply is built again.
    - A refresh brings at most the cell under the user; the city loop
      (`city-loop.ts`) asks for the others between two refreshes, also with
      `ring=off` (the cells visited before). Both send the same choices
      (`cityChoices`).
    - A cell the loop could not get is logged and named in the status line. It
      raises no message and turns no switch back.
    - New terrain and a new anchor redraw the held parts in the same turn,
      shifted, so no frame shows them beside their ground.
    - After a scheme switch the parts change one by one, so for some seconds two
      schemes stand side by side; the ground and the light follow the last part
      drawn.
- **The land-use tint:**
  - **The layer switch** (`tint` in the layer bar) is a uniform, not a mesh
    layer: the layers subscriber calls `buildingView.setLandUseTint(on)`,
    and boot sets it once from the store, so toggling never rebuilds.
  - **AR builds no tint:** `groundTint: () => arSession === undefined` in
    `cityChoices`, because AR draws no ground plane (the ground lives on the
    desktop scene, outside the content AR reparents). Leaving AR paints it
    again.

## Examples

```bash
pnpm run dev   # http://localhost:5186
```

## Error reporting

`monitor-start.ts` is the first import, so an error in any later module is reported: under the app name `osm-demo`, only on our own hosts, and only while the site's switch is on (the framework's `utils/app-monitor.ts.md`). It also fills the switch into the settings drawer. The worker gets `name: workerReportName()`, both when it is made and when its file is asked for again. What a report may carry: `utils/sentry-options.ts.md`.

## Tests

No unit tests — it is DOM wiring. It is covered end to end by
`playwright-tests/`, which drives the real shell: the rule-table
tier it reports, the category picker it builds, the status line it assembles,
and the failure message it shows when a tile cannot be fetched.

## The time-of-day blend

- `?scheme=timeofday` chooses the blend. Its look weights are store state
  derived from the sun (`selectLookWeights`, `osm-store.ts`; the rule is
  `look-driver.ts`); `?lookWeights=a,b,c,d` (normalised on read, invalid
  input ignored with a warning) pins them instead, a test and review hook.
- The painted light does not follow those weights but its own range of sun
  heights (`painted-evening.ts`), which `?paintevening=high,low` replaces;
  pinned look weights decide it too.
- The refresh builds `resolveLook(choice, {ar})`, so AR builds `AR_COLOUR_SCHEME`.
- Every full mesh goes to `sunFollow.followMeshScheme(scheme)`, which hands
  the view `followMeshScheme(scheme, weights)`
  (`city-look.ts`): a blend mesh sets the view's look weights, a fixed one
  clears them and sets the scheme's ground, plates and trim. The plates'
  colour comes from the view's city look, not from this file.
- The light blends with the looks while a blend mesh is drawn (the view's
  `drawsBlend`, from the scheme the mesh was BUILT in, so AR's
  build keeps its own scheme's light): each look's light, the fields the viewer
  set kept, mixed by the look weights (`look-light.ts`). A fixed build takes
  the dialog's settings as they are.
- **The sun is store state** (`sun`, `osm-store.ts`): the time controls,
  the hotkeys, a re-anchor and the drivers move it, all through the sun
  follower (`sun-follow.ts`, created after the light dialog): its one
  store subscription hands new look weights to the view and runs THE SUN
  STEP for a new sun (one `buildingView.setSunAndLight`, then the
  draw-distance readout, whose haze start the light moves, the controls
  and, unless the timelapse plays, the dialog's brightness). `main.ts`
  keeps only the wiring: `moveSun` for the controls, `placeMoved` for a
  re-anchor, `followMeshScheme` for each mesh, `viewLight` for the dialog.
- **The drivers** (`sun-driver.ts`): `?now=1` follows the real clock (held
  at the night's edge), `?timelapse=<seconds>` plays the evening from 12
  degrees to civil dusk, looped. A pinned `?time=` wins over both, the
  timelapse over the clock, each loser named in a warning. The boot sun is
  the chosen driver's, so the first frame does not jump. A hand on the time
  controls stops the driver; a re-anchor does not (under `?now=1` it goes
  to the clock's instant at the new place). While the timelapse plays
  the look weights follow every frame, the sun step at most every 250 ms
  and once after the last move, at the start of a frame. Which driver runs
  is store state (`selectSunDriver`).

## The neighbour ring (on unless `ring=off`)

- `ringAtBoot` read once; with the ring on init sends `ring: true`, and with
  `ring=off` every ring path below is skipped.
- With the browser's data saver on a link without the `ring` key has no ring
  either, init sends `skipNeighbours: true` so the worker fetches no neighbour
  except one the scoring near the border needs, and the status line says that only this part of the map is
  loaded.
- The worker's `ringChanged` notice goes to `createRingFollowUp`, fed with
  the refresh's busy state, so a ring cell waits for the refresh in flight
  instead of aborting it, and a failed cell asks for nothing. It then wakes the
  city loop. Only when no place is shown does it start an ordinary refresh.
  A missing cell the place needs is the worker's to ask for again, after a wait; its
  notice `ownCellArrived` starts a refresh unless one runs. `setRefreshBusy` is `busyThen`,
  which tells the followers after the busy marks, so a refresh one of them
  starts is the one left showing.
- `showRing` (after each drawn reply, and at once for a failed cell) writes `data-ring`, `data-ring-cells` and
  `data-ring-forests-waiting` on the scene pane and the perf log's load
  marks (the ring's settling once). The forest layer's client is wrapped
  to record each tile's latest reply for that count (`createRingForestWatch`
  over `ringFlower(position)`).
- A `perf=1` boot calls `buildingView.loadDrawn("centre")` on the first
  part (and `loadDrawn("ring")` once the ring's cells are drawn), so the frame
  that draws it stamps the time, and passes
  `reportMemory` so the worker's memory and step times reach the log.
- With `orbit`, the orbit's `cityDrawn()` waits for the ring's last cell.
- **The globe around the city** (`worldShownAtBoot`: always, but for the browser suite's `world=off`). Its
  controller, `world-trial.ts`, is part of the page's own code, so no slow file
  can leave the city alone. The controller imports the globe at
  once, after `fetchGlobeAhead` has fetched the globe's code already beside the worker's start; the view's
  renderer then has a stencil buffer and the worker reads the outer heights a
  zoom finer, and the view's haze is built able to take the mean air density
  along the line of sight (`hazeAlongView`, `building-view.ts`). With
  `world=off` no further file is asked for. The
  orbit starts once the globe is drawn, so its frames are the globe's. When the
  globe fails, or its code does not arrive in time, the orbit still runs, with
  the city's own frames: the log's `world` section then ends in `failed`.
- **Why the ring's status is not store state.** It is a diagnostic, not app
  state a user acts on: the ring shows no state of its own on the page, no
  control reads it and nothing in the store depends on it. Its three readers are the scene
  pane's attributes (for the browser suite), the perf log's load marks
  (`BuildingView`'s bounded diagnostic buffer, like the perf recorder and
  the orbit marks) and the one-shot orbit gate (like `boot-orbit.ts`'s own
  `booted`/`drawn` flags). Each is written in one place, `showRing`. Should the ring grow a visible state (a progress line,
  a switch), that state belongs in the store.
