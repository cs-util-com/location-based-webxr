# Changelog

## [Unreleased]

### Added

- **`reportWorkerErrors`** (`utils/app-monitor`) reports the errors of a worker
  that reports nothing itself, with their stack.
- **`utils/worker-errors`** (deep import): `forwardWorkerErrors`, the line such a
  worker calls. It loads no error service.
- **`visualization/atmosphere/ground-fog`** (deep import): `createGroundFog`, low
  fog over the land around a drawn city, in the valleys and in drifting banks, as
  a term in the haze's shader with one texture. It shows only over land whose
  heights are known, and thins out from 7 to 14.5 km around the city's middle.
  `AtmosphereHazeOptions.groundLayer` takes any
  `HazeGroundLayer`; without one the haze's shader is unchanged.
- **`visualization/atmosphere/ground-fog-looks`** (deep import): its looks;
  `groundFogChoice` reads a switch (`m4`, `m2`, `off`); `GROUND_FOG_DRIFT` is how fast the banks
  and the gaps between them drift.
- **`visualization/atmosphere/ground-fog-maps`** (deep import): `FOG_EDGE_CELLS`,
  the size of the map that `setEdge` takes.
- **`utils/measured-point`** (deep import): `errorAlongM`, the expected error of
  a measured point in one direction, read from its new field `covariance`.
  `measurePoint` now raises both when the rays miss the point by more than the
  assumed aiming error explains; `good` and `weak` are judged by the new field
  `placesErrorM`, which is not raised.
- **`state/recording-measurements`** (deep import): `measurementsOfRecording`
  gives the lengths and areas measured in a recording as plain data (with
  `moveRay`, after its rays were moved like the recording's photos), and
  `measurementsInPhotoFrame` puts them where the recording's photos are.
- **`state/measurements-slice`** and **`state/measurements-view`** (deep
  imports): the recorder's slice of rays and what is worked out from it, for an
  app that records or edits measurements. Recordings keep their action types.
- **`test-utils/measuring-rays`** (deep import): the recorded actions of points
  at known places, for tests.

### Changed

- **`initAR` logs an error when the session cannot start** (`ar/webxr-session`),
  before it rejects as before: a page that only shows the reason still has it in
  its error reports.

### Removed

- **Breaking: `visualization/atmosphere/haze-ground-layer`** is gone. Use
  `createGroundFog` of `visualization/atmosphere/ground-fog`; the type
  `HazeGroundLayer` is in `atmosphere-haze` now.

### Fixed

- **The ZIP of a session that is still being written no longer fails** with a
  `NotFoundError` (`storage/zip-export`): the browser's own files of unfinished
  writes (`.crswap`) are left out.

## [1.34.0] - 2026-12-30

### ⚠️ Breaking changes

- **`DraftFileStore` reads reject when a file is there and cannot be read**
  (`storage/opfs-draft-store`): `getText` and `getBlob` resolve undefined
  only for a file that does not exist, and `keys()` rejects when the
  directory cannot be listed (was: undefined and `[]`). A caller that took a
  failed read for "no draft" could write over the draft. Writes and removals
  still never throw.
- **`DraftFileStore.clear` is gone** (`storage/opfs-draft-store`): nothing
  empties a whole draft any more. Remove the keys with `remove`.
- **`utils/sentry-options`** (deep import) no longer starts the SDK:
  `initSentry`, `startErrorReporting`, `startWorkerErrorReporting`,
  `workerSentryOptions` and the type `ErrorReportingStart` are gone, use
  `utils/app-monitor`.
- **Requires `gps-plus-slam-js` 1.33.0 or later** (was 1.31.0). Local metres
  are true metres of the ellipsoid at the zero point now, up to 0.7 % different
  from before. An app that draws its own map in metres takes them from
  `metersPerDegreeAt` of that library, or from `osm-h3`, whose `enuFrameAt`
  follows. Reference points and anchors stored earlier shift by up to 0.27 m per
  100 m from their zero point at 51 degrees; they are not converted. Since 1.31.1
  the licence limits the liability by statute instead of by an amount.
- **`OccluderSinkHandle` has a new required member `occlusionMesh()`**
  (`visualization/occluder-sink`): a hand-written handle (a test double) must
  add it.
- **`writeAction` and `writeFrame` resolve to the bytes they wrote**
  (`storage/opfs-storage`; was: nothing). Code that passes or
  returns them where a `Promise<void>` is expected, such as a hand-written
  `StorageBackend`, must await them instead.
- **`groundBaseColour` in `GROUND_BASE_GLSL` takes nine arguments**
  (`visualization/ground-base-colour`; was six), and `gain` is a
  `vec3`: a shader that calls it must pass the new ones.
- **`PerfTimeline` has a new required field `unjudgedIntervals`**
  (`utils/perf-recorder`): code that builds a timeline for `summarizeFrames`
  or `buildPerfReport` by hand must set it, to 0 when the governor judged every
  frame.
- **`MockOPFSDirectoryHandle.removeEntry` rejects for a folder that is not
  empty** (`test-utils/browser-mocks`), with an `InvalidModificationError` as in
  a browser, unless `recursive` is set (was: it removed the folder).

### Added

- **`checkAllPermissions`, `requestAllPermissions` and `subscribePermissionChanges`**
  (`sensors/permission-checker`) take the permissions that `allMandatoryReady`
  insists on (`MandatoryPermission[]`). Without it they insist on all four, as before.
- **`utils/app-monitor`** (deep import): `startMonitor` starts an app's error
  reports with a switch, a limit per page load and the full commit as version;
  nothing is sent from an automated browser or from a host that is not named.
  `startWorkerMonitor` and `workerReportName` do the same for a worker. Options
  for an app of its own: `hosts`, `fixedMessages`, `noClicks`.
- **`utils/report-setting`** (deep import): the setting of that switch.
- **`utils/report-switch`** (deep import): its checkbox.
- **`TOUR_MAX_GROUND_M`** (`ar/tour-blocks`): the largest `groundM` that the tour
  format takes, either way (500 m).
- **`TourManifest.saves`** (`ar/tour-manifest`): the ids of the saves that led
  to a tour file, oldest first, at most 2000. Optional; a tour without it reads
  as before.
- **`visualization/atmosphere/haze-ground-layer`** (gone since): a low haze over
  the ground beyond an edge that a map of distances gives, for a drawn city that
  ends; `AtmosphereHazeOptions.groundLayer` takes it. Without it the haze's
  shader is unchanged.
- **`visualization/atmosphere/open-water-surface`** (deep import):
  `OpenWaterSurface`, the open water of a map in one mesh, from a pond to the sea.
  Patches of noise float with the current, so no pattern repeats from any distance.
  Foam lies at banks, behind pillars and on steep waves. It stands in the scene's own
  light, cloud shadows and haze and fades out over a range of distances. It mirrors
  the sky that is drawn: `AtmosphereHaze` gives that to a material with
  `userData.atmosphereHazeSky`, and lays it over the painted water that such a
  material names with the macro `ATM_HAZE_WATER`. The geometry says how long the waves are, where the
  bank is and how the water flows.
- **`visualization/fountain-spray`** (deep import): the jets of all fountains in
  one draw.
- **`utils/within`** (deep import): a time limit for a promise that may never
  settle, which a blocked thread does not use up.
- **`utils/measured-point`** (deep import): `measurePoint`, the point where rays
  aimed at one spot from several places meet, with its expected error and with
  one missed ray left out.
- **`utils/measured-shape`** (deep import): the length, level distance, height
  difference and area of points in space.
- **`weather`** (new entry `gps-plus-slam-app-framework/weather`):
  `createWeatherSource` gives the weather of a place and an hour as plain numbers
  from MET Norway or Bright Sky and keeps it on the device for use without a
  network; `weatherState` names an hour in one word.
- **`visualization/atmosphere/cloud-soft-light`** (deep import): the light of the
  marched clouds, scattered many times and shaded by the clouds toward the sun,
  as TypeScript and as a GLSL chunk, for a page that marches its own clouds.
- **`SkyAtmosphere.setCloudLowSun({ fill, dip })`** and `setCloudSlabLowSun`: the
  slab's light at a low sun, for a page whose ground is lit by more than the real
  sky. `cloudSoftFill` is its formula. Off by default.
- **`SkyAtmosphere.setCloudSoftLight(soft)`** and `setCloudSlabSoftLight`: the
  cloud slab's soft light (the default) or, with false, the flat top's.
- **`ar/photo-poses`** (deep import) and **`ar/photo-poses-worker`** (deep import):
  `requestPhotoPoses` gives corrected camera poses and the lens for a stretch of
  photos, or the recorded poses with the reason; `runPhotoPosesWorker` is the one
  call in an app's module worker that does the calculation. The request
  activates the license itself, so a page without a store can use it.
- **`ar/walk-captures`**, **`ar/walk-windows`** and **`ar/walk-window-settings`**
  (deep imports): which photos of a recording a walk is planned with, and the rule
  and values that cut it into the pieces its photo positions are calculated in, so
  that every app gets the same pieces. `photoPosesLimitMs` (`ar/photo-poses`) is the
  time a piece may take. `utils/spacing` holds the helpers they share.
- **`ar/photo-positions-file`** (deep import): `writePhotoPositions` and
  `readPhotoPositions` for `photo-positions/1.json`, the file of a recording's zip
  that keeps corrected photo positions and their lens. The reader takes a file from
  anywhere and refuses in words, never by throwing.
- **`storage/capped-response-body`** (deep import): `readResponseBodyCapped`, for an
  app that reads a public data service.
- **`geo/approx-distance`**: `approxDistanceMetres` in a module of its own, for a
  page that must not load `h3-js`. `geo/h3-proximity` still exports it.
- **`checkedVeilRiseDeg`** (`visualization/atmosphere/horizon-veil`, a deep
  import): the range check of a veil's rise (0 to 90 degrees) that
  `horizonVeilRise` makes, for an app that must refuse a bad rise before it
  changes anything.
- **`ArSessionCallbacks.onRenderError`** (`ar/webxr-session`): called once per
  session for the first render that throws. Such a throw no longer ends the AR
  frame loop: tracking, captures and per-frame callbacks go on, and the render
  is tried again with a growing pause of at most 15 s, during which the
  camera keeps following the phone.
- **`hasOwnProgramCheck`** (`visualization/program-compile-check`): whether a
  material belongs to a `compileAndCheckPrograms` called with the new
  `ownsFailure` option, so that a second watcher of the renderer leaves its
  failed link to that caller.
- **`AtmosphereHazeOptions.alongView`**
  (`visualization/atmosphere/atmosphere-haze`): the haze takes the mean air
  density along the line of sight instead of the density at the camera's
  height, so land seen from high up keeps its haze.
  `AtmosphereHaze.setAlongView` switches it, and throws on a haze made without
  the option. Its colour comes from the light along the line of sight, for which
  it samples two more textures. Off by default.
- **`SkyAtmosphereOptions.trueHorizon`** (`visualization/atmosphere`): the sky
  below the horizon repeats the sky just above the true horizon, which dips
  below level with the observer's height, so it meets an `alongView` haze.
  Off by default.
- **`SkyAtmosphereOptions.environment`** (`visualization/atmosphere`): `false`
  bakes no environment map and leaves `scene.environment` alone, for a sky in a
  scene where no material would read it. On by default.
- **`PerfRecorder.frame(atMs, chained, judged)`** (`utils/perf-recorder`): with
  `judged` false the frame time is recorded, and counted in the timeline's new
  `unjudgedIntervals`, as one the governor did not get. With the governor on
  such a report says `replayable: false` and gives their number;
  `summarizeFrames` takes `governorOn` as a second argument (default true).
- **`utils/undo-all`** (deep import): `undoAll(undo, what)` runs a list of
  clean-up steps last first, warns about one that throws and runs the rest.
- **`ar/environment-mesh`** (deep import, and in the `ar` barrel):
  `createEnvironmentMesh` builds the occupancy grid, the mesh and the depth
  feed as one unit. It carves and meshes at the same confidence floor,
  releases the mesh when the feed fails to start, and switches the mesh mode
  and debug skin while depth keeps arriving.
- **`OcclusionMesh.getTriangles()`**: the drawn surface as
  `{ positions, indices }`, or null, for a physics collider.
- **`createOccluderSink` works without a worker** (`visualization/occluder-sink`):
  `createWorker` is optional and the mesh is then built on the main thread.
- **`visualization/viewer-pose`** (deep import): `ViewerPose` and
  `hasUsablePosition`, which says whether a pose can place a window around
  the camera, and `latestUsablePose`, which keeps the last one that can.
- **`subscribeReplayOccupancy` returns a function with `reset()`**
  (`state/replay-occupancy-subscriber`): it drops the pending refresh and the
  remembered pose. `createEnvironmentMesh` calls it on `clear()`.
- **`utils/finite-triple`** (deep import): `isFiniteTriple(v)`, whether the
  first three components of an array are finite numbers. A missing or a too
  short array is not.
- **`OpfsOsmBlobStore.listEntries(prefix)`** (`osm-bridge`): key, size and
  last write of the stored entries, which `osm-h3` needs to delete its oldest
  map cells. A file that the store did not name itself is left out.
- **`CheckedDraftFileStore`** (`storage`): what `openDraftNamespace` and
  `createDraftFileStore` now return, a `DraftFileStore` with two more calls.
  `read(key)` gives the file, `'absent'` or `'failed'`, and `listKeys()`
  gives `undefined` when the listing failed: what `getText`, `getBlob` and
  `keys()` say by rejecting, for a caller that wants an answer instead.
- **`LockHold.unanswered`** (`storage/save-target`): set when no lock manager
  answered `holdLock`, which `granted: false` alone did not tell from a name
  held elsewhere.

### Changed

- **The cloud slab is lit softly** (`cloudMode: 'slab'`,
  `visualization/atmosphere/cloud-slab`): at a low sun its clouds stay bright,
  with a sunny and a shaded side, where they went dull grey; at noon little
  changes. It reads at most 8 more columns of the noise a pixel, usually 4.
  `setCloudSoftLight(false)` keeps the light before. Dome and sheet clouds are
  unchanged.
- **The feed that the `subscribe` option of `createMeshSurface` returns may
  carry `reset()`** (`ar/mesh-surface`): `MeshSurface.reset()` then calls it. A
  plain function still works.
- **The physics demo's mesh is filled through the occluder sink**, so its
  `OcclusionMesh.getAabbs()` is always empty: that list comes only from
  `OcclusionMesh.update`. Take the boxes from the mesher
  (`meshOccupiedCells(...).aabbs`) and the triangles from `getTriangles()`.

### Fixed

- **`raycastPointer` aims through the pointer in a running AR session**
  (`visualization`): three.js leaves the camera's inverse projection stale there,
  so a ray missed the pointer the more, the closer it was to the screen's edge.
- **Clouds near the horizon have clean edges** (`cloudMode: 'slab'`,
  `visualization/atmosphere/cloud-slab`): against a bright evening sky they were
  jagged like a comb. The march places its samples alike in every pixel, and a
  flat ray takes up to twice as many. `cloudSlabStepCount` is new, and
  `cloudSlabNodes` takes the count and places its nodes at 0.3 of a step by
  default (was 0.5).
- **`createTwoMapSunShadow` no longer turns a scene black at night**: a page
  opened with the sun below the floor had shadow-casting lights without a
  map, and WebGL refused every draw of a lit material.
- **A broken camera position no longer opens the mesh window** at the start and
  after a `clear`: a depth feed kept the pose of every sample, so one without a
  finite position replaced a usable one that came while the refresh throttle was
  closed, and the whole grid was meshed. After a `reset()` of
  `createMeshSurface`, a refresh still waiting with a pose of the old frame is
  dropped.
- **A mesh with a radius keeps it while the camera has no usable position**
  (`createMeshSurface` with `occlude: true`, the recorder's occluder): a
  refresh without one, or with one that is not finite, meshed the whole grid,
  which then hid content far behind the radius. It now keeps the window of
  the last usable position.
- **A failed call of `indexedDbKeyValueStore` keeps its error's name**
  (`storage/key-value-db`): when the request itself failed, the call rejected
  with a general `Error`, so a page could not tell a full storage
  (`QuotaExceededError`) from any other failure. It now rejects with the
  browser's error, and a transaction aborted without a reason rejects with an
  `AbortError`.

## [1.33.0] - 2026-12-21

### ⚠️ Breaking changes

- **`createRevisitCorrectionFeed` and `startRevisitCorrectionFeed` no longer
  keep an in-memory text log** (`ar/revisit-correction-feed`):
  `RevisitCorrectionFeed.logText` and `RevisitCorrectionFeedOptions.maxLogLines`
  are removed. Switches, resets, skips, stops and session end continue to log
  through the `RevisitCorrection` logger (reaching `diagnostics/logs.txt` in a
  recording), and every check record, segment reset, stats snapshot and config
  remains in the store as `diagnostics/note` records.

- **The perf recorder logs rung changes, not share changes**
  (`utils/perf-recorder`): `shareChange()` is `rungChange()`, whose entry is
  `{ atMs, from, to, setting, mode, averageMs }`; the timeline's
  `shareChanges` and `droppedShareChanges` are `rungChanges` and
  `droppedRungChanges`, the limits' `shareChanges` key is `rungChanges`, and
  the report's `now.share` is `now.rung` with `now.setting` (numbers by
  name). The summary reads `rung changes N` and
  `forests rung N (mode) · <setting>`.

- **`RevisitSwitchEvent` has a new required field `tSwitch`**, the
  correction's own switch time, beside `t`, the time the page received it.
  Code that builds a `RevisitSwitchEvent` (a test double, a wrapper) must
  set it.

- **The RecorderApp's `revisit-switch` note changed the meaning of
  `tSwitch`.** It held the time the page received the correction; it now
  holds the correction's own switch time, and the receive time moved to
  the new field `tReceived`. A note with `tReceived` comes from a new
  recording, whose `tSwitch` is the switch time; a note without it comes
  from an older recording, whose `tSwitch` is the receive time.

- **`LeafletMapOverlay.updatePosition()` takes no arguments.** It was
  `updatePosition(dtSeconds = 0, camera?)`; a frame loop that passes either
  argument no longer compiles. Heading-up mode no longer reads the camera:
  it points the map's north edge once at true north of the scene root
  (`headingUpQuat(90)`), so the map shows the live heading between GPS
  fixes. That orientation is written into the map's local frame, so
  heading-up needs a `mapParent` at the scene root with identity rotation
  (the recorder's `CameraFollower`); with the default parent (the camera)
  the map turns with the head.

- **Heading-up mode no longer draws the heading line on the user dot.**
  `LeafletMapOverlay` passes `showUserHeading: false` to `drawMapData`
  while heading-up is on, and redraws when `setHeadingUpEnabled()` switches
  the mode; north-up keeps the line. The line holds the heading of the last
  GPS fix, while straight ahead on a heading-up map already is the live
  heading, so the line lagged every turn between fixes.

- **Replay no longer paces the RecorderApp's `refPoints/addRefPointEntry`
  by itself.** `extractActionTimestamp` returns `null` for that action, so
  a `ReplayEngine` or `startReplaySession` without a `timestampOf` replays
  it with no pause around each mark. A consumer replaying RecorderApp
  recordings must pass `timestampOf`: a reader that returns
  `payloadEpochTimestamp(action)` for that action type and
  `extractActionTimestamp(action)` for every other (the RecorderApp and
  the PhysicsDemo do).

- **`odometryFrame` is a reserved slice key** of `createSlamAppStore`:
  passing `extraReducers.odometryFrame` now throws, as for the other
  built-in slices. An app that registered its own `odometryFrame` slice
  must rename that slice key.

### Added

- **`ar/mesh-surface`, `ar/surface-smoothing` and
  `ar/mesh-neighbourhood-normal`** (deep imports; `createMeshSurface`,
  `MESH_DEPTH`, `MeshSurface` and `MeshSurfaceStats` also in the `ar`
  barrel): the depth mesh cursor of the Tour Viewer, now shared.
  `surface.pick()` gives the eased point under the screen centre for the
  reticle's `surfacePick`; `surface.pick({ x, y })` gives the raw hit of a
  tap in normalised device coordinates and leaves the ring alone. The
  `occlude` option lets the same mesh hide virtual objects behind real
  surfaces.

- **Cloud shadows for a whole scene** (`visualization/atmosphere`):
  `CloudShadow.setStrength(0..1)` fades them without a recompile; a
  `ShaderMaterial` with `userData.cloudShadow = true` takes them too; and
  `SkyAtmosphere.configure({ cloudRepeat })` draws the sky's clouds, and with
  them their shadows, a whole number of times smaller at the same cover. The
  defaults (1, off, 1) change nothing.

- **`visualization/standing-figure`** (deep import, and in the
  `visualization` barrel): `createStandingFigure` stands a flat picture of a
  person or animal in the scene. It turns about its body axis towards the
  viewer, shows its back from behind, swaps and mirrors poses without
  touching the shared textures, leans, sways, stretches, rests on its
  outline and fades. A round shadow and a cast sun shadow are options; its
  `casterVersion` says when the shadow map has to be drawn anew. An app
  outside this repository can use the same figure as the Tour Viewer.
- **`visualization/shadow-receiver`** (deep import): `createShadowPlane`, the
  ground that shows a cast shadow, is now built as a file of its own.
- **`ar/tour-integrity`** (deep import): checks a ZIP against its
  `manifest.json` at open, on entry reads and on complete copies. Its open
  and copy checks and `ar/tour-signature`'s `signedMessage` and
  `verifyManifestSignature` accept an optional signature context, one line
  ending in a newline. The default keeps the exact tour prefix.
- **`test-utils/tour-signing-fixture`** (deep import): builds signed
  archives for tests.

- **`visualization/atmosphere/map-look`** (deep import): the map look as
  parameters of one weight from 0 (today's physical look) to 1.
  `mapLookParameters(weight, toneCurve, { todayStartRatio? })` returns
  the exposure-compensation offset in EV, the haze veil, the density scale
  and, for a caller that gives its own start, the haze start ratio; it
  writes nothing, and the ACES curve is refused until its offset is
  measured. `mapLookFill(scene)` owns the one hemisphere fill light, at a
  fixed ratio to the sun. `altitudeBlend`
  is the smoothstep band the globe's ground-sky weight now uses.
  `OLD_TOWN_LOOK` is a second set of values (type `MapLook`): a softer, warmer
  fill and haze. `mapLookParameters` takes it as the option `look`, and the
  fill's `setIntensity` as its third argument; both use `MAP_LOOK` when it is
  left out, and refuse a look with a value out of range (`RangeError`);
  `checkedMapLook` is that check for an app that keeps a look.

- **The revisit correction feed records every segment reset as it
  happens.** Each reset the client counts (the app's: a frame move or a new
  recording; the client's own: a pose jump or gap) goes into the attached
  store as a `diagnostics/note` of kind `revisit-reset` with its time `t`,
  its `reason` and the running count `resets`, so a recording shows when
  each reset came between its checks; their count matches `workerResets`
  in the stats.

- **`JSON_FILE_TYPE` from `storage`** (`storage/zip-export`): file type
  descriptor (`application/json`, `.json`) alongside `ZIP_FILE_TYPE` and
  `PDF_FILE_TYPE` for `shareOrDownloadBlob` and `prefersFileShare`.
- **`utils/dated-file-name`** (deep import): `datedFileName` and
  `undatedFileName`, local-time date stamping for downloaded or shared files
  with `suffix` (default, `-YYYY-MM-DD-HHMMSS`) and `prefix`
  (`YYYY-MM-DD-HHMM-`) placements.
- **`utils/draw-cost`** (deep import): `DrawCost` and `describeDrawCost`,
  formatting per-frame GPU draw-call and triangle counts while keeping
  unmeasured frames distinct from zero-draw frames.
- **`utils/perf-recorder`** (deep import): `createRing`, `createPerfRecorder`,
  `sortedPercentile`, `summarizeFrames`, `buildPerfReport`, `reportJson`, and
  their types for bounded frame-time recording and text-plus-JSON perf
  reports.
- **`ZIP_APPEND_DIRECTORY_LIMITS` from `storage/archive-limits`**: the
  directory caps of a recording's zip (200 000 entries, a 32 MiB
  directory), which the in-place append and every reader of a recording's
  zip use (`storage/zip-reader` exports it as
  `RECORDING_DIRECTORY_LIMITS`).

- **Experimental burst photo merge** (`ar/experimental-burst-photo/*`,
  marked experimental: the API may change or go away). Pure functions that
  merge a burst of camera frames with poses into one photo: sharpness
  selection, pose-seeded phase correlation refined by Lucas-Kanade,
  exposure matching and a drizzle merge at 1x to 4x. The synthetic
  findings (`docs/2026-12-06-0711-experimental-burst-photo-merge-findings.md`)
  say where it helps and where it does harm. `sharpnessScore` now accepts
  any numeric array.
- **One store for several recordings.** `resetSlamAppState()` returns a
  `createSlamAppStore` store to a fresh store's state, except for the
  slices its new `keepOnReset` option names (`gpsData` is refused). The
  `qrDetected` slice answers it by clearing its markers and keeping
  `maxHistory`. The new `readCompassOptions` getter option replaces the
  six fixed compass options and is read each time the opt-ins are applied,
  so a settings change reaches the next recording in the same store.
- **Replay session hooks for an app's own layers.** `startReplaySession`
  takes a `wireLayers(scene)` option that returns `ReplaySessionLayers`
  (`markerParent`, `mapOverlay`, `dispose`); the session wires them
  before its store bridge and releases them on dispose or a failed start.
  Its `store` option now accepts any `SlamAppStore<ReducersMapObject>`,
  so an app store with its own slices fits without a cast.
- **`composition/replay-session`** and **`composition/store-subscribers`**:
  the new deep paths of the replay session and the store bridge. The old
  `state/replay-session` and `state/store-subscribers` paths stay as
  re-exports.
- **`utils/run-all-then-throw`**: `runAllThenThrow(steps)` runs every
  teardown step and then rethrows the first error.
- **`utils/drive-proxy-url`** (deep import, moved here from the Tour
  Viewer): `driveProxyBaseUrl(hostname)` picks the site worker's Drive
  CORS proxy for a page: its own `/api/drive-proxy` on every deployment,
  branch and commit previews included, and production's absolute URL on a
  dev host. The Tour Viewer and the RecorderApp's QR level source use it,
  so Drive-hosted QR levels now load on a preview.
- **`drawMapData` option `showUserHeading`** (on by default): `false`
  draws the user dot without its view-direction line. The heading-up
  `LeafletMapOverlay` turns it off.

- **Revisit correction** (experimental): corrects the drift of the raw
  odometry when the camera comes back to a place seen earlier, from the
  library's revisit worker. Four new deep entries:
  - **`ar/revisit-correction-feed`**: `createRevisitCorrectionFeed`,
    `startRevisitCorrectionFeed` (the worker client on one AR session; posts
    corrections into the store as `revisitCorrectionReceived`, records every
    check record as a `diagnostics/note` of kind `revisit-check`, and keeps
    a bounded copyable log). It reports each correction through
    `onSwitch` (`RevisitSwitchEvent`: outcome, reason, apply time), gives
    its stats and its config as note details (`statsDetail()`,
    `configDetail()`), and mirrors its switch, reset, skip and stop lines
    into the app log.
  - **`ar/revisit-correction-registry`**: `createRevisitCorrectionRegistry`
    (re-places registered scene objects from the store's correction; frozen
    by a frame move; `lastApplied` counts the objects the last correction
    re-placed), `selectRevisitCorrection`. While no frame moves, every
    object is placed on every correction by the library's map at its time
    (`getRevisitCorrectionAt`): the open segment's own correction, a
    finished segment's chained to the later ones, so objects of finished
    segments follow each correction of the open one. It follows
    corrections whatever the alignment switch. An `onPlaced(object, t1)`
    hook runs once per write, so an AR-space registry can re-apply a
    relocalization jump on top.
  - **`ar/revisit-worker`**: `runRevisitWorker`, for an app's module
    worker file.
  - **`state/odometry-frame-slice`**: `odometryFrameReducer`,
    `selectOdometryFrameMoves`: a counter of the moves of the raw odometry
    frame (relocalization, origin reset, tracking restart).
- **Corrected odometry everywhere:** `selectOdometryPositions` returns the
  revisit-corrected odometry (in the current raw frame; one warning in the
  log when the library throws), `selectRawOdometryPositions` the record as
  stored, which the fused GPS markers and the replayed pose read,
  `selectNearbyGpsEvents`
  (`ar/targets/nearby-position`) pairs the fixes with it, a GPS event
  records its pose read time as `odomCapturedAt` (`ARPose.capturedAt`
  carries the XR frame time), and `createSlamAppStore` takes
  `enableRevisitAlignment` (default off) to dispatch the library's
  `setRevisitAlignmentEnabled(true)` once `gpsData` exists.
- **`storage/repair-session-folder`**: `repairSessionFolder`,
  `earlierTagOr`, `type SessionRepair`. Makes a killed recording's folder
  whole before its zip: drops the empty action, image and `session.json`
  files, then rebuilds `session.json` (when missing, or always). Shared by
  the Recorder's unfinished-zip completion and the Tour Viewer's orphan save.

- **`FailureTracker.getTotalFailureCount()`** (`utils/failure-tracker`):
  every failure since creation or `reset()`; a success does not clear it.
  A required member of the exported interface, so a hand-written
  `FailureTracker` must add it.

- **`utils/drop-empty-file`** (deep import): `dropEmptyFile(folder, name)`
  removes a file a refused write left empty. Best effort: never rejects,
  logs a failure as a warning.

- **`visualization/occluder-mesh-worker-client`**: `flushOccluderMeshLogs()`
  writes the open mesh-summary window of every live occluder now, so an app
  can put the last window into a recording's log when the recording stops.

- **`utils/frame-histogram`** (deep import): `createFrameHistogram` and
  `FRAME_HITCH_THRESHOLDS_MS`, the fixed-bin frame-interval statistics
  (p50, p95, max, hitch counts, dropped-frame estimate), now built as an
  entry so the Recorder's perf samples use the same percentiles.

- **`utils/perf-device`** (deep import): the device probe, `readPerfDevice(env)`
  and `readBrowserDevice(canvas, gl)` return the user agent, pixel ratio,
  screen and canvas sizes, cores, memory, GPU names and pointer kind, null
  wherever the browser hides one. Moved from the OsmDemo perf log, so the
  Recorder's diagnostics describe a device with the same fields.

- **Camera-frame consumers beside QR** (`/ar`):
  `registerCameraFrameConsumer({ captureSize, onFrame, intervalMs?,
wantsFrame? }) => unregister` gives a second CV consumer (an image matcher)
  its own throttle, busy veto and blit at its own size. On a frame both are
  due, both read the same camera image and pose into separate buffers. QR's
  captures are unchanged by test.

- **Rectangular planar targets**: the QR pose, size and vote modules take a
  target aspect ratio (height over width, default 1 for a QR code, which is
  unchanged bit for bit), so a printed rectangular image can share the QR
  pipeline; `sizeM` is then the rectangle's width.
  - **`ar/qr/qr-pose`**: `buildObjectPoints(sizeM, aspectRatio?)`,
    `SolveQrPoseInput.aspectRatio`, `isValidAspectRatio`,
    `assertAspectRatio`.
  - `QrParallaxSizeOptions.aspectRatio`, `QrMultiViewPoseOptions.aspectRatio`,
    `QrGpsVoteInput.aspectRatio`, and a last `aspectRatio` argument on
    `viewErrorAtRotationPx`, `estimateQrSizeFromDepth` and
    `estimateQrSizeFromDepthDense`.

- **A compile-and-link check for a switch that recompiles programs**
  **`visualization/program-compile-check`** (deep import):
  `compileAndCheckPrograms(renderer, scene, camera, { timeoutMs? })`
  runs `compileAsync` and resolves `null` when every program the scene's
  materials now use linked, otherwise a message naming the failure; a
  compile past `timeoutMs` (15 s by default) is a failure.
  Never rejects, and the renderer's debug settings come back. Older
  programs three keeps for a material (a failed tier's) do not count.
- **`SunShadow.follow(sunDir)`** (`visualization/sun-shadow`): places the
  light as an `update` that renders nothing would, and never renders, for
  a caller that already decided this map waits. Returns false before the
  first render.
- **`ReplayEngine` options** (`state/replay-engine`): the option
  `timestampOf` paces a replay by an app's own reader of each action's
  time; `startReplaySession` forwards `timestampOf` to it.
  `payloadEpochTimestamp` reads a positive finite `payload.timestamp`, for
  such readers. Also on the `state` and root barrels, with the types
  `ActionTimestampReader` and `ReplayEngineOptions`.

### Changed

- **The RecorderApp stores its images at half the camera's size by
  default** (resolution divisor 2, was 1; the quality stays 0.7 and the
  range stays 1 to 8). The revisit matcher shrinks every image to its
  default 480 px long edge anyway. Replayed walks at half size (two walks
  with corrections, matcher at 480 px) gave no correction later or missing
  beyond what re-encoding the same images at their own setting gives; the
  matcher accepted about 7 points fewer image pairs. An image is about
  56 kB instead of about 194 kB, so an hour of recording is projected at
  about 360 MB of zip instead of about 856 MB. The COLMAP export and the
  splat trainer take the stored size as it is (a full splat window of the
  recorded cameras now trains on about a third to half fewer pixels per
  photo; splat quality at half size is not measured); the frame tiles,
  still decoded at half of the stored image, show a quarter of the
  camera's size. A saved setting is kept.

- **Needs `gps-plus-slam-js` 1.31.0 or later**: the dependency range is
  raised to `^1.31.0`. The revisit correction feed passes no ingest tuning,
  so it takes the library's new defaults: a capture is posted when it comes
  at least 0.9 of 1000 ms after the last one (was 2000 ms), and a check
  compares at most 10 candidates. A feeder at 1 s or slower has every
  capture posted (the worker compares it unless a newer one is waiting),
  and the feed records about twice the `revisit-check`
  notes and corrections of before; its log still keeps 3000 lines, about
  50 minutes at one check a second.

- **The RecorderApp captures an image every second by default** (was every
  2 s; the range stays 250 ms to 10 s). With the opt-in revisit correction
  on, every capture reaches it and its corrections come earlier; every
  recording, with it on or off, holds about twice the photos. A saved
  setting is kept. The earlier corrections were measured on replayed walks
  of up to about 16 minutes; the worker keeps 1000 keyframes, about 17
  minutes at 1 s, and longer walks are not measured yet.

- **Alignment maturity counts how far the device moved, not only how far the
  GPS fixes spread.**
  `createGpsExtentTracker().update(points, odometry?, odometryFrame?)` takes
  the store's odometry of the same fixes
  (index-parallel, raw `selectRawOdometryPositions`); given, it returns the
  smaller of the GPS extent and the odometry extent of the device fixes,
  compared only within one odometry frame (`selectOdometryFrameMoves`: a
  tracking restart or a relocalization is no walk). New
  `tracker.updateFromState(state)` reads all three from the store. The AR
  parent target's `isMature()` feeds it, so one far-off first fix with the
  device standing still no longer ends the follow phase. On a walk whose first
  fix was far off, maturity now comes later (once the device itself has
  walked the 40 m floor), and a walk whose frame moves come more often than
  every 40 m of walking never matures. The same bounded extent reaches the
  QR mint, so a level's `mintQuality.alignmentGpsExtentM` and its 10 m
  `headingUncertain` marker read it too: a short walk can now be marked
  where its GPS spread alone was over 10 m (on the start-at-code sweep, 78 %
  of short-walk codes marked against 74 %, with the same heading error on
  the unmarked ones). Levels saved before this keep the GPS-only number.
  Called without `odometry`, `update` is unchanged.

- **Needs `gps-plus-slam-js` 1.30.0 or later**: the dependency range is
  raised to `^1.30.0`, for the library's new alignment height, with which
  every app on the framework places its content: a GPS fix whose altitude
  the browser reports as `null` no longer counts as altitude 0, which could
  put content hundreds of metres too low or too high for minutes (until the
  first fix with an altitude the height still comes from the placeholder
  0); after the first 20 s with altitude the height lags the AR tracking's
  vertical drift about half as much as before, instead of averaging the
  whole walk; and one far-off altitude reading moves it less. The cost:
  the height moves more from fix to fix, so content can shift up to about
  9 cm per fix on a clean walk (the per-fix step grows from 0.008 to
  0.091 m); late steps are larger (the largest after +120 s grows from
  0.19 to 1.35 m); and it steps by more than 3 m a little more often, also
  at the end of those first 20 s, by about 20 m where the altitudes
  themselves are tens of metres off. The library has no switch back to the
  1.29.0 height. The library's 1.27.0 ships
  `gps-plus-slam-js/revisit-worker`, which the revisit correction feed uses;
  its 1.28.0 reads the compass through the WebXR camera pose, so an app whose
  camera is pitched or rolled no longer has its alignment pulled off the
  compass; its 1.29.0 adds the revisit alignment switch (off by default), the
  optional pose read time `odomCapturedAt` on a GPS event, and the selectors
  that place content by a corrected past pose. The floor is required:
  framework code uses these 1.29.0 symbols (`odomCapturedAt`,
  `setRevisitAlignmentEnabled`, `getCorrectedOdometryPositions`,
  `getRevisitCorrectionAt`, `revisitFinishedCorrections` and
  `segmentStartT`).
- **Moved modules, old paths kept:** the WebXR support probe moved to
  `sensors/webxr-support-probe`, and `alignment-maturity` and
  `position-precision` moved to `utils/`. The old deep paths
  (`ar/webxr-support-probe`, `state/alignment-maturity`,
  `state/position-precision`) re-export them unchanged.

- **`writeSessionMetadata` (`storage/session-metadata-record`) resolves
  `Promise<boolean>`**: `true` when written, `false` (after logging) when
  the write failed. It still never rejects.
- **`writeSessionMetadata` (`storage/opfs-storage`) leaves no empty
  `session.json`** when its write is refused; it still rejects.
- **Occluder mesh log** (`createOccluderMeshWorker`): one debug line per
  10 s window while meshes arrive, instead of one per mesh (about 4.5 lines
  a second on a phone, half of a recording's session log). The line counts
  every mesh and gives the cell range, the modes, the average and longest
  build time and how many meshes ran on the main thread
  (`Meshes: <n> in <s> s, <min>-<max> cells (<modes>), ...`). A mesh 10 s
  or more after a window opened starts the next one, so a long pause does
  not stretch a window. The open window is written by `dispose` (AR exit)
  or by the new `flushOccluderMeshLogs()`, which an app calls when a
  recording stops so the last window lands in that recording's log. The
  new export is additive; nothing else in the API changes.
- **`SunShadow.release()`** also frees the VSM blur target and cancels a
  render still pending, so nothing reallocates the map before the next
  `update`. The light keeps casting; a caller that renders while released
  sets the shadow's intensity to 0.
- **`TwoMapSunShadow.release()` means hands-off**: both maps freed and the
  shadow drawn at intensity 0; `update` only remembers its input and
  touches neither the light nor a map until `restore()`, which re-aims the
  light along the newest sun and renders both maps once. `dispose()` gives
  the sun back its cast flag and shadow intensity, aimed along the newest
  sun.
- **New refusals in `createTwoMapSunShadow`** (`RangeError`): `update` with
  a `sunDir` that is not a unit vector (within 1e-6), which would read as
  a low sun and draw no shadow; and `marginM` that is not > 0, which made
  the pose throw for a sun near the zenith.
- **`casterGeneration` encodes layer names** (`encodeURIComponent`), so a
  name holding `|` or `:` cannot alias another layer set. A key stored
  from an earlier version differs for such names; it is a cache key, so
  the only effect is one re-render.

### Fixed

- **`normalizeBearingDeg` returns `+0` for `-0` and is exact for in-range
  values** (`utils/bearing-degrees`), so it now equals the inline
  `((x % 360) + 360) % 360` everywhere except that an in-range bearing comes
  back unperturbed (12.3 stays 12.3).

- **The robust plane fit samples every point count** (`ar/qr/qr-size-from-depth`,
  `fitPlaneRobust`). Its triple sampler overflowed double precision and
  returned one index whenever the count of depth reads divided 512, so the
  dense QR size measurer found no plane at 16 or 32 reads and lost its
  outlier robustness at 48. It now steps an exact 32-bit generator and
  takes each index from the high bits.

- **A link to the production Drive proxy opens on a branch or commit
  preview** (`storage/share-link`, `normalizeShareUrl`). With a proxy base
  configured, `https://gps.csutil.com/api/drive-proxy?id=<id>` rewrites to
  `<base>?id=<id>`, so a preview's relative base fetches it from its own
  proxy instead of production's, which refuses a preview origin. Only that
  exact origin and path; every other address still passes through. The
  rewritten address is also the key of what is stored per archive, and no
  migration moves the old keys:
  - An archive cached earlier under the absolute address is downloaded
    once more on a deployment; it then shares one entry with a Drive share
    link of the same file. Offline, it does not open until that download.
    The old cache entry stays orphaned in storage.
  - A link trust record keyed under the absolute address is not found, so
    an open whose trust rests only on the link starts from no record once
    after the update.

## [1.32.0] - 2026-11-24

### ⚠️ Breaking changes

- `visualization/ar-world-group-alignment`: **alignment changes land in
  the frame they arrive.** `enableArWorldGroupAlignment` no longer eases
  the group over about 0.3 s: every new alignment, large or small, is
  copied exactly into `arWorldGroup.matrix` in the frame it is read, so the
  world under the group jumps at once instead of sliding. Smoothing, if an
  app wants it, belongs to the app. The `lerpRate` option is removed (it
  has nothing left to set); `createAlignmentLerper` is unchanged and stays
  for apps that drive their own group.
- `ar/replay-scene`: **replay follows the same rule.** The desktop replay
  scene no longer eases `arWorldGroup` toward each alignment; the new
  `applyReplayAlignment(matrix)` writes it exactly, in the frame it
  arrives, and `startReplaySession` uses it. `getAlignmentLerper()` is
  removed: wire `applyAlignmentMatrix: applyReplayAlignment` into
  `wireStoreSubscribers` instead. An app that wants smoothing adds it
  itself, as the RecorderApp does for its live AR view (it drives its own
  `createAlignmentLerper` from `ar/wire-ar-scene.ts`).
- `ar/qr/qr-tracking-controller`: `dispatchVotes` is typed
  `(votes) => boolean | void`. Returning `false` says it cast no votes;
  otherwise the controller asks every deferred anchor to re-place once, and
  returning nothing keeps today's meaning. A callback whose expression body
  returns another value (`(v) => list.push(...v)`) no longer type-checks and
  needs braces. The type is not `unknown` on purpose: `unknown` would also
  accept `async () => false`, whose Promise would release silently.

- **`tour.json` version 5: stations hold children, stories hold their own**
  (`ar/tour-manifest`, `ar/tour-stations`, `ar/tour-story`,
  `ar/tour-blocks`). A station holds one ordered list `children`: a free
  block, or a story `{ id, kind: 'story', title, children }` holding its
  blocks, choices and quizzes in the order a visitor meets them. A block
  lives in one place, so being in a story is what shows it; a story block
  carries its `advance`, and a choice's `goto` names a child of the same
  story. Child ids are one namespace across the tour. Versions 1 to 4 are
  refused with `TourManifestOlderFormatError`: no migration.
  `TOUR_OBJECT_RECORD_FORMAT` is 5, so a draft record of format 4 reads as
  older. Removed: `TourStation.blocks` and `.steps`, `TourStep`,
  `TourStepAction`, `TourStationContent`, `parseTourStationContent`,
  `tourShownBlockIds`, `checkTourBlockIdsUnique`.
  `placeTourBlocks` loses its `shown` argument. Added:
  `parseTourStationChildren`, `checkTourChildIdsUnique`, `tourStories`,
  `tourStoryBlocks`, `tourStationStoryBlocks`, `tourStationBlocks`,
  `tourStationChildIds`, `tourChildPlace`, the `tourChildren*` functions,
  `tourFreeBlocks` and the types `TourStationChild`, `TourStory`,
  `TourStoryChild`, `TourStoryBlock`, `TourChoice`, `TourQuizEntry`.
  The test-utils export `tourStationContentArbitrary` is gone: use
  `tourStationChildrenArbitrary`. Reading a station's blocks: `tourStationBlocks(station)`,
  or `tourFreeBlocks(station)` for the ones standing in the world.

- **AR-space correction, consequences for existing code:**
  - `SlamAppRootState` gains the required `arSpaceCorrection` slice; a
    hand-built root state (a test fixture) must add
    `arSpaceCorrection: { observations: [] }`.
  - `arSpaceCorrection` is a reserved `extraReducers` key.
  - `SEGMENTING_ACTION_TYPES` gains
    `arSpaceCorrection/relocalizationObserved`, so the Tour Viewer's capture
    geo join and the splat recording reader decline a recording that holds
    a relocalization, and the QR sighting fold segments at it.
  - GPS anchors and deferred anchors claim their objects through
    `ar/pose-committer`: putting an anchored object under another anchor, or
    tracking it for the correction, now throws (`is already committed by`
    or `nested pose committers are not supported`).

- **Every container is a folder** (`ar/tour-story`): a story is
  `{ kind: 'folder', role: 'story', title, children }` (was
  `kind: 'story'`), read and written in that shape. A folder without a
  role is a plain folder: it groups free blocks and plain folders, nests
  at any depth, and carries an optional `pose` (a rigid frame; its
  `scale` is read only as 1, since a scale other than 1 waits for a
  renderer that scales the whole group). A child's offset with its
  folders' poses composed in stays within `TOUR_ITEM_MAX_OFFSET_M`, as a
  single pose's does. A story stands only at a station's top and
  holds no folder. `isTourStory` is now `isStory`, with `isTourFolder`
  and `isTourBlockChild`; `tourChildrenFreeBlocks` is gone (use
  `tourFreeBlocks`, which flattens plain folders, or the new
  `composeTourFolderPose` and `decomposeTourFolderPose`); `TourChildrenPlace` carries a `path`.

### Added

- **Nearby targets**: which trackable targets (QR codes now; 2D images,
  3D objects later) are near enough to search for, so a frame-costly
  tracker can skip far-away ones.
  - **`ar/targets/nearby-targets`** (deep import): `nearbyTargets` (a pure
    kernel with a GPS gate with hysteresis, a dead-reckoning state and an
    AR gate for recent sightings), `timeSlot`, `firstIndexAtOrAfter`,
    `checkNearbyParams`, `DEFAULT_NEARBY_PARAMS`.
  - **`ar/targets/nearby-position`** (deep import):
    `createNearbyPositionSource` (the store's GPS event series as the
    kernel's input, memoised per series and trimmed to the look-back by
    binary search) and `odomNueOfWebXr`.
  - **`ar/targets/tracker-capture-gate`** (deep import):
    `createTrackerCaptureGate`, the generic tracker capture gate. Each
    tracker (QR now; images and objects later) registers its targets, its
    cadence per situation (in gate, outside, unknown, burst after a hit),
    `isBusy`, `lastHitAtMs` and `forceOn`; `wantsFrame(nowMs)` tells the
    camera whether any tracker wants the frame (pass it as the capture's
    `wantsFrame`), `kindsFor(nowMs)` which trackers get it and for which
    targets (capped at k, default 3). Stateless per call; with every
    tracker busy it returns before reading the position.
  - **`state/position-precision`**: `deviceAccuracySeriesM`, the rolling
    device accuracy median per reading.

- **AR-space content correction** for ARCore relocalizations: the raw
  observations go into a new built-in `arSpaceCorrection` slice (recorded,
  segmenting); the jump of each, compensated for the camera's own motion,
  and the correction of every older epoch are derived by selectors; a
  registry bakes each jump once into the transforms of the objects it
  tracks, so they keep their place in the current raw frame.
  - **`ar/ar-space-correction`** (deep import): `jumpTransform`,
    `correctionTrack`, `epochAt`, `shownLocalMatrix`, rigid helpers.
  - **`state/ar-space-correction-slice`** (deep import):
    `relocalizationObserved` (keeps only the six observation fields),
    `selectCorrectionTrack`, `selectArSpaceEpochAt`.
  - **`state/ar-space-world`** (deep import): `selectArSpaceToWorld`
    (`A * Delta(e)`) and `arSpaceWorldPose`. NOT for world or map
    consumers yet: until the GPS alignment is fitted on the corrected
    odometry, they misplace content by about the jump size after a
    relocalization. Inspection and tests only.
  - **`ar/ar-space-correction-registry`** (deep import):
    `createArSpaceCorrectionRegistry` (`track`, `untrack`, `attach`,
    `isAttached`); every corrected object receives an `arcorrected` event
    per jump carrying the applied local correction `M`. A removed object is
    untracked at once; a hint given after tracking re-dates the placement.
  - **`ar/ar-content-watcher`** (deep import): `enableArSpaceCorrection`
    creates the `arContent` group under `arWorldGroup`; whatever is added
    to it (or to a group marked with `arCorrection.container`) is corrected
    with no further call, also after a container is moved.
    `arCorrection.track` takes a `capturedAt` hint before or after the add,
    `exclude` keeps an object out, `attach` follows a new store.
  - **`ar/pose-committer`** (deep import): one committer per object, now
    shared by GPS anchors, deferred anchors and the registry.
- **Content anchors that re-place only while none of it is in view**, at
  its current and its new pose, after two frames out of view. Until the
  alignment is mature and while no code has voted, it follows the alignment
  as scene-root content does. After an odometry frame switch (a frame-epoch
  change, or a camera position step above 1 m between two frames) it
  follows the alignment for a short window, whose longest span grows with
  the session's length. A code lock re-places it once, at once.
  - **`ar/deferred-anchors`** (deep import): `deferredAnchor`.
- **Is any part of an anchor's subtree in view?** A conservative test that
  never says "out" while a drawn part is in view (CSS3D objects count as
  their origin point only), so content can re-place only while none of it is
  visible: per-renderable spheres (instanced, sprite, skinned and morphed
  meshes included) merged down to 32 per anchor (skinned, morphed and
  constant-size sprite parts are never merged),
  every XR sub-camera with its layers, a side margin, the target pose, and a
  1 s refresh for changes it cannot follow live.
  - **`ar/anchor-visibility`** (deep import): `isAnchorInView`,
    `createAnchorView`, `updateAnchorView`, `createAnchorBoundsCache`,
    `markAnchorBoundsChanged`, `anchorBoundsNeedRefresh`,
    `ignoreForAnchorVisibility`, `mergeForAnchorBounds`.
- **One `.glb` chunk reader, shared**: the tour's `checkGlbInert` now
  reads through it (same verdicts and reasons), and the Tour Viewer's
  model optimizer and asset optimizer check page use it instead of their
  own copies, so every reader refuses the same malformed files.
  - **`utils/glb-chunks`** (deep import): `readGlbChunks`, `GLB_MAGIC`,
    `GLB_CHUNK_JSON`, `GLB_CHUNK_BIN`.
- **`utils/data-uri`** (deep import): `decodeDataUri(uri, maxBytes)`
  decodes a strict base64 `data:` URI after checking its decoded size
  against the cap from its length alone (a refusal carries that size);
  `decodedLengthOf(payload)` is that length. The one decoder for glTF
  data URIs: the tour media check and the Tour Viewer's glTF import.
- **`storage/zip-reader`** (deep import): one capped open of a zip Blob,
  and the shared entry-name rules. `withCappedZipEntries` opens an
  untrusted zip Blob under the directory and entry caps,
  hands its entries to `use` and closes the reader once `use` settles;
  `isActionEntryName` is the parser's own rule for which entries are
  replayed as actions, and `isMacOsMetadataName` the rule for what a macOS
  re-zip adds (`__MACOSX/`, `._` files). `rebuildZipWithEntries` now opens
  its input through `withCappedZipEntries`; its errors are unchanged.
- **`utils/image-header`** (deep import): a WebP's result carries `alpha`,
  whether its header says the image has alpha (the VP8X alpha flag or the
  VP8L alpha bit; a simple lossy VP8 never has it).
- **PINHOLE intrinsics from a projection matrix, shared**: moved here from
  the Recorder's COLMAP export, so the export and the Tour Viewer's splat
  trainer reader read a recording's lens through one implementation (the
  continuous pixel convention, no half-pixel step).
  - **`utils/pinhole-from-projection`** (deep import):
    `pinholeFromProjection`, `PinholeIntrinsics`.
  - **`test-utils/synthetic-qr-walk`** (deep import): now built, for the
    Tour Viewer's synthetic recording builder.
- **Veils blend by strength, and the sky balance joins `configure`**
  (`visualization/atmosphere`): `SkyAtmosphere.setHorizonVeil`,
  `AtmosphereHaze.setVeil` and `AtmosphereHaze.setRim` take a `strength`
  in [0, 1] (1 by default, today's veil and rim), with the veil colour
  premultiplied by it, so a blend of looks weights the veil without a
  division; `null` now zeroes the veil colour too. The new
  `checkedVeilStrength` (`horizon-veil.ts`) validates it.
  `SkyAtmosphere.configure({ skyBalance })` sets the balance in the same
  call as the sun and the visibility, so a step that moves all three costs
  one rebuild and one bake; `setSkyBalance` delegates to it.
- **Cached two-map sun shadows over a whole city**: a near map on the sun,
  fitted to the camera distance and snapped to its texel grid, and a far
  map over the loaded city on a second light of zero intensity; both
  render only on a sun step, a caster change, a re-centre or a zoom step,
  never per frame, and the strength ramps from 2 to 8 degrees of sun. The
  `phone` tier (two 1024 maps) is provisional until a phone measurement
  sets it.
  - **`visualization/two-map-sun-shadow`** (deep import): the controller,
    `createTwoMapSunShadow`.
  - **`visualization/two-map-shadow`** (deep import): `withTwoMapShadow`,
    the light-chunk rewrite that blends the two maps (moved here from the
    look-dev page).
  - **`visualization/shadow-fit`** (deep import): the geometry (half-width
    steps, centre snap, ramp, caster distance, far planes, `CityBox`).
  - **`visualization/two-map-shadow-rig`** (deep import): the tiers
    (`SHADOW_TIERS`, `effectiveShadowTier`), the derived caster mode
    (`castingMode`), layer flags, `casterGeneration` and `planMapRenders`.
  - **`visualization/shadow-casting`** (deep import): `applyShadowCasting`
    writes both shadow flags per mesh for a mode.
- **`createSunShadow` gains a cached-map API** (`visualization`):
  `update(now, { distanceM?, farM? })` overrides the distance and far
  plane per render, `wouldUpdate(now)` asks without rendering, `release()`
  frees the map, and `lightFollowsSun` keeps the light along the current
  sun between renders. `sunShadowPose` takes `farM`. The depth bias is now
  pinned to 0 (restored on dispose).

- **The haze can fade toward a colour of the app's own**
  (`visualization/atmosphere`): `AtmosphereHaze.setVeil(colour)` sets a
  scene-linear veil colour the distance fades toward in place of the sky's
  colour (`null`, the default, gives the sky's colour back; read back by
  `veil`), and `AtmosphereHaze.setRim(centre, innerM, outerM)` raises the
  boundary fade from `innerM` to complete at `outerM` around `centre`, so
  the edge of a ground that ends is fully hazed (`null` takes it off).
  Both draw in atmosphere mode only and throw `RangeError` on a bad value
  without changing anything.
- **The sky meets a veiled ground without a step**
  (`visualization/atmosphere`): `SkyAtmosphere.setHorizonVeil(colour, riseDeg)`
  gives the visible sky the veil colour at and below the horizon, fading
  back to its own colour with the height `riseDeg` (1/e there; 0 leaves
  the sky as it is; `null` takes it off). Uniforms only; the bake never
  draws it. The new `horizon-veil.ts` holds the weight as a CPU twin
  (`horizonVeilRise`, `horizonVeilWeight`) and its GLSL
  (`HORIZON_VEIL_GLSL`).
- **The sky's colour can be balanced** (`visualization/atmosphere`):
  `SkyAtmosphere.setSkyBalance(gain)` with its `skyBalance` getter,
  `AtmosphereHaze.setSkyBalance(gain)` with its getter, and the haze uniform
  `HazeUniforms.atmHazeSkyBalance` apply a per-channel gain to the sky's
  radiance before the clamp and the horizon veil, in the visible sky and in
  the environment bake. A change re-bakes; the same gain again does
  nothing; `null` (the default) is no gain. A non-finite or negative
  channel throws `RangeError`. The app calls the haze's setter too, so the
  distance fades toward the balanced sky.
- **The AO can be reapplied without recomputing it**
  (`visualization/ambient-occlusion`): `AmbientOcclusion.reapply()`
  multiplies the AO the last `render` computed onto the frame just drawn,
  the blend alone, and returns false (drawing nothing) while off, after
  dispose, before an AO was computed, after a `render` that threw, since
  the AO was switched off and on, or once the drawing buffer changed size.
- **An answer can end the story** (`ar/tour-story`): a choice option may
  carry `end: true` instead of a `goto`, so two branches that never meet
  again each end on their own. `end` is `true` or absent and never beside a
  `goto`; anything else fails the file at every minor.
- **One list of block kinds** (`ar/tour-kinds`): `TOUR_KINDS` holds what the
  format knows about each kind, and `TOUR_BLOCK_VIEWS`,
  `TOUR_FREE_BLOCK_VIEWS`, `TOUR_BLOCK_TEXT_RULES` and `TOUR_WORLD_VIEWS` are
  derived from it. New: `tourBlockRefs` and `tourBlockAssetIds` (the assets a
  block names), `sinceMinor` per kind, so a tour is written at the minor its
  kinds need, and the read toolkit `ar/tour-block-read`.
- **Plain folders can be written back** (`ar/tour-station-pose`,
  `ar/tour-folder-pose`, `ar/tour-manifest`, `ar/tour-story`): a world
  object (`TourObject`) names the plain folders holding its block in
  `folder` (ids, outermost first; absent at the station's top), set by
  `tourObjects` and the new `tourFreeEntries`, kept by a creator's draft
  record (`tourObjectRecord` / `parseTourObject`) and left out of the
  block by `tourObjectBlock`. `decomposeTourFolderPath` turns a pose in
  the station back into one in the innermost folder, so a writer can put
  each object into its folder rather than flattening the group. A plain
  folder may carry a `title` (`TOUR_FOLDER_TITLE_RULE`, the story title's
  rule); one over its cap is left out of a newer minor's file and
  reported as a `folderTitle` drop.
- `TourChildDrop` names a plain folder's scale other than 1, read as 1,
  as a `folderScale` drop.
- **A short text has more world views than a pin** (`ar/tour-kinds`): `sign`
  (a sign on posts) and `edgeHint` (a hint that keeps to the screen's edge
  while its spot is out of view), beside `pin` and `ground` (an arrow on
  the ground toward the point it points to).
- **A short text's look fields** (`ar/tour-short-text`, a new deep entry):
  `role` (`instruction`, `label`, `warning`), `orientation` (`world`,
  `upright`, `face`), `readAtM` (the distance its words read from, 1 to
  40 m; `shortTextLetterHeightM`), `pointsTo` (a point in its station's
  frame, within 1000 m), `lang` (a BCP-47 tag), and the ground arrow's
  `style` (`ribbon`, `vanes`, `footprints`, `lights`, `floor`),
  `bendDeg` (up to 60 degrees either way), `floorPlacement` (`lying`,
  `hovering`, `upright`), `captionOnArrow`, `color` and `darkColor`
  (`#rrggbb`). Every field is optional and read in every view. A value
  of the wrong type fails at every minor; an unknown word or an
  out-of-range value fails a file of this minor and is dropped, alone,
  from a newer one.
- **A picture has more world views than a plane** (`ar/tour-kinds`):
  `framed` (a print in a frame with a plate), `cutout` (a cut-out standing
  on the ground) and the viewpoint views `thenNow`, `sharpen`, `finder`,
  `window` and `viewer`, which line the picture up with the place from one
  spot; without a viewpoint a viewpoint view is drawn as a `plane`.
  `TOUR_PICTURE_WORLD_VIEWS` (with its type `TourPictureWorldView`) lists
  the world views and `TOUR_PICTURE_VIEWPOINT_VIEWS` the viewpoint ones.
- **A picture's own fields** (`ar/tour-kinds`): `credit` (up to 200
  characters) and `year` (text, up to 24), shown on a plate and in its
  sheet; `showTag` (a cut-out's tag at its foot, absent: shown); and
  `viewpoint` (`TourPictureViewpoint`: the eye point and the camera's turn
  in the station's frame, the lens's `hfovDeg` from
  `TOUR_PICTURE_MIN_HFOV_DEG` to `TOUR_PICTURE_MAX_HFOV_DEG`, 10 to 120,
  and the subject's `distanceM` from `TOUR_PICTURE_MIN_DISTANCE_M` to
  `TOUR_PICTURE_MAX_DISTANCE_M`, 1 to 500 m). Every field is optional and
  kept in every view. A viewpoint that breaks a rule fails a file of this
  minor; a newer one's drops only the viewpoint and keeps the picture.
- **A video stands in the world** (`ar/tour-kinds`): its views are
  `screen`, `cutout`, `porthole`, `window` (the clip deep in an opening of
  a wall) and `standHere` (a projection that develops while the visitor
  stands on its spot) beside the story's `card`, so a free
  video is no longer story-only. Its world fields: `widthM` (required in a
  world view, kept in a card), `start` (`TOUR_VIDEO_STARTS`: `enter`,
  `near`, `look`, `tap`; absent: `enter`), `withinM` (a `near` start's
  distance, `TOUR_VIDEO_MIN_WITHIN_M` to `TOUR_VIDEO_MAX_WITHIN_M`, 1 to
  20 m), `sound` (`TOUR_VIDEO_SOUNDS`; absent: `off`), `alpha`
  (`TOUR_VIDEO_ALPHAS`: `none` or `stacked`; absent: `none`) and `loop`
  (`TOUR_VIDEO_LOOPS`; absent: `off`); in every view `captions` (WebVTT
  text) and `poster` (an image asset shown while the clip waits).
  A video's `widthM` takes the picture's bounds (`TOUR_PICTURE_MIN_WIDTH_M`
  to `TOUR_PICTURE_MAX_WIDTH_M`, 0.05 to 50 m). As with a short text's
  look fields, a `start`, `sound`, `alpha` or `loop` of the wrong type
  fails at every minor, and an unknown word fails a file of this minor. In
  a newer one an unknown `start`, `sound` or `loop` is dropped, alone, and
  the video still shows; an unknown `alpha` skips the whole video, since
  shown without it a newer clip's matte half would stand on screen.
- **A video has a viewpoint** (`ar/tour-kinds`): `viewpoint`, a picture's
  viewpoint (`TourPictureViewpoint`, the same rules), the spot to stand on.
  It is read by the views in `TOUR_VIDEO_VIEWPOINT_VIEWS` (`standHere`) and
  kept in every other view, so a view switch loses nothing.
  `tourSeenFromViewpoint(kind, view)` says whether a block of a kind in a
  view is drawn from its viewpoint (a picture in
  `TOUR_PICTURE_VIEWPOINT_VIEWS`, a video in `TOUR_VIDEO_VIEWPOINT_VIEWS`).

- **`storage/save-target`** (deep import): saving a file in place.
  `pickWritableFile` (the open dialog for one `DownloadFileType`, write
  permission asked on the same gesture), `pickSaveFile` (the save dialog,
  opened before the call returns), `releaseUnusedPick`, `isSameFile`,
  `createSaveTarget` (writes over the opened file, refusing with
  `InPlaceRefusal` when it changed, is gone or is over `maxBytes`; a
  touched file is told from a changed one by the `'tail'` check, the last
  64 KiB, for a zip, or the `'hash'` check, a SHA-256 of the content), and
  `holdLock` (an exclusive Web Lock on a prefixed name, with the policy
  without Web Locks as `withoutLocks: 'grant' | 'refuse'`). Every sentence
  a user reads can come from the caller. Also exported:
  `SAME_FILE_TAIL_BYTES` (the tail check's 64 KiB) and
  `DEFAULT_IN_PLACE_REFUSALS` (the default refusal sentences). Moved from
  the Tour Viewer.
- **`storage/picker-errors`** (deep import): one reading of a rejected
  picker. `classifyPickerRejection` - an error named `AbortError` is
  `'cancelled'`, anything else `'unavailable'`.
- **`storage/autosave`** (deep import): when to save by itself.
  `createAutosave` (a save a quiet delay after the last change, at the
  latest a maximum wait after the first, never while held, one at a time,
  paused after a save that did not land), `autosaveFits` and the defaults
  `AUTOSAVE_DELAY_MS` (3 s), `AUTOSAVE_MAX_WAIT_MS` (30 s) and
  `AUTOSAVE_MAX_BYTES` (200 MiB). Moved from the Tour Viewer.
- **`storage/save-slot-wait`** (deep import): waiting for one save slot,
  `waitForSaveSlot`. Moved from the Tour Viewer.
- **`storage/file-picker`** (deep import): whether the open file picker
  exists, `hasFilePicker`. Moved from the Tour Viewer.
- **`utils/keyed-chain`** (deep import): tasks in order per key,
  `createKeyedChain` (`run`, `exclusive`, `pendingKeys`). Moved from the
  Tour Viewer.

- **A model's views, notes, sections and clip, part of `tour.json` version
  5** (`ar/tour-blocks`, `ar/tour-manifest`). A model block gains
  four world views besides `placed` - `ghost`, `hotspots`, `cutaway`,
  `toy` (`TOUR_MODEL_WORLD_VIEWS`; every one needs `sizeM`) - and three
  optional fields: `animation` `{ name, autoplay }`, `annotations` (1-32
  notes `{ position, normal, title (64), text? (1024) }` in the model's own
  space) and `sections` (1-4 named planes a cutaway steps through; an empty
  list of either reads as absent). New
  exports: `TOUR_WORLD_VIEWS` (the one set of world views, for renderers),
  `TOUR_MODEL_NOTE_RULES`, `TOUR_MODEL_MAX_NOTES`,
  `TOUR_MODEL_SECTION_RULES`, `TOUR_MODEL_MAX_SECTIONS`,
  `TOUR_MODEL_ANIMATION_RULES`, `TOUR_MODEL_SPACE_MAX` and the types `TourModelWorldView`, `TourModelNote`, `TourModelSection`,
  `TourModelAnimation`, `TourModelVector`. `TourModel['view']` widens from
  `'placed'` to `TourModelWorldView`. A note's or a section's
  `normal` shorter than `TOUR_MODEL_MIN_DIRECTION_LENGTH` (1e-9, a policy floor) is a zero direction:
  it fails a file of the reader's own minor, and a lenient read of a newer
  minor leaves out just that note or section, reported through
  `onDropped` as a field drop (`annotations[i]` / `sections[i]`).

- **A tour's recurring characters, five story views and the advance
  when the line ends, part of `tour.json` version 5** (new `ar/tour-characters`;
  `ar/tour-blocks`, `ar/tour-story`, `ar/tour-manifest`). A tour may
  declare `characters` (`{ id, name, image }`, at most
  32), and a `character` block may name one by its new
  optional `character` field: the block then takes the declaration's name
  and image, and the writer keeps them inline too. A character block gains
  the story views `bubble`, `speak`, `two-stations`, `portrait` and
  `popup` (`TOUR_CHARACTER_VIEWS`), and a story block the advance
  `{ mode: 'lineEnd' }`. New exports: `parseTourCharacters`,
  `TOUR_CHARACTER_VIEWS` and the
  types `TourCharacter`, `TourCharacterDrop`, `TourCharacterView`;
  `TourManifest` gains an optional `characters`, `TourManifestDrop` a
  character drop.

- **A declared character's frames sheet** (`ar/tour-characters`, part of
  `tour.json` version 5). A declaration may name `frames`, an image asset
  holding his four poses as one sheet: four equal cells in one row, left to
  right `idle`, `talk-a` (mouth half open), `talk-b` (mouth open) and
  `beckon` (an arm out to the viewer's right), on a transparent
  background, every figure centred in its cell, feet on one baseline. New
  export `TOUR_CHARACTER_FRAMES`. The
  `image` stays his one pose and the fallback; a `frames` that is not an
  image asset, or that is his `image` itself, is refused at this minor.
  Read leniently, only the field is dropped: he stays with his one image,
  and `TourCharacterDrop` reports it in its new member that carries a `field`
  (`characters[i].frames`); a drop without `field` is the whole
  declaration.

- **A long text on a reading stand, part of `tour.json` version 5**
  (`ar/tour-blocks`, `ar/tour-manifest`). A long text gains the world view
  `lectern`: a reading stand at the block's pose that keeps its facing,
  free at its station or a story's block. `TOUR_WORLD_VIEWS` now holds
  `lectern`, and the new type `TourLectern` joins `TourObject` (a switch
  over an object's `kind` gains a `longText` case).

- **The sky's and the clouds' building blocks, the frame recorder and two
  small helpers are built subpaths**, for a typed globe that composes the
  sky from its parts. They are low-level deep imports, not semver public
  API: their signatures may change in a minor release. Their behaviour is
  unchanged; until now only the no-build globe lab could load them, by
  page path.
  - **`visualization/atmosphere/atmosphere-model`** (deep import): the
    physical atmosphere's numbers and its CPU maths.
  - **`visualization/atmosphere/atmosphere-scattering`** (deep import):
    the CPU twin of the scattering passes.
  - **`visualization/atmosphere/atmosphere-glsl`** (deep import): the
    atmosphere's GLSL, generated from the model.
  - **`visualization/atmosphere/atmosphere-luts`** (deep import): the
    look-up-table passes, the environment bake and the readbacks.
  - **`visualization/atmosphere/cloud-layer`** (deep import): the 2D cloud
    layer and its noise texture.
  - **`visualization/atmosphere/cloud-hex`** (deep import): hex-tiling of
    the clouds' big shapes.
  - **`visualization/atmosphere/cloud-live-noise`** (deep import): the
    clouds' noise evaluated live, per octave.
  - **`visualization/atmosphere/cloud-coverage`** (deep import): the
    clouds from a coverage map.
  - **`visualization/atmosphere/cloud-sheet`** (deep import): the clouds
    on a flat sheet a camera can fly through.
  - **`visualization/atmosphere/cloud-slab`** (deep import): the clouds as
    a thin ray-marched volume.
  - **`visualization/atmosphere/cloud-shadow`** (deep import): cloud
    shadows on three.js's lit materials.
  - **`utils/frame-run`** (deep import): one frame-recorder run.
  - **`utils/frame-run-report`** (deep import): its phone-readable summary
    and export.
  - **`utils/frame-target`** (deep import): a frame target checked from a
    run's threshold counts.
  - **`utils/glsl-float`** (deep import): the GLSL float-literal formatter.
  - **`sensors/permission-state`** (deep import): the prompt-free
    Permissions-API query.

- **A long text as a reading sign, part of `tour.json` version 5**
  (`ar/tour-blocks`, `ar/tour-manifest`). A long text gains the world view
  `reading`: a short sign at the block's pose, turned toward the viewer,
  that opens the whole text on a tap, free at its station or a story's
  block. `TOUR_BLOCK_VIEWS.longText` is now `lectern`, `reading`,
  `card` and `TOUR_WORLD_VIEWS` holds `reading`; the new type
  `TourReadingSign` joins `TourObject` (a switch over an object's `view`
  gains a `reading` case); `tourFloorView('longText', 'free')` is now
  `'reading'` (it was `null`), so a free long text in a view this reader
  does not know falls back to the reading sign instead of being skipped.

- **A long text read aloud, with a read-along track, part of `tour.json`
  version 5** (`ar/tour-blocks`, `ar/tour-manifest`, new `ar/tour-timing`).
  A long text gains an optional `narration` `{ audio, timing?,
voiceCredit?, synthetic, durationMs? }`: `audio` names an audio asset,
  `timing` names the block's own new archive entry `timing/<blockId>.json`
  (a track of `{ startMs, endMs, from, to, text? }` segments over the
  body's plain text, with the text's hash), `voiceCredit` is at most 200
  characters, `synthetic` reads as false when absent, and `durationMs` is
  1 ms to four hours. New exports: `TourNarration`,
  `TOUR_NARRATION_RULES`, `TOUR_NARRATION_MAX_DURATION_MS`, and from
  `ar/tour-timing` `parseTourTiming`, `parseTourTimingText`,
  `tourTimingStaleReason`, `tourTimingEntryName`, `TourTimingError`, the
  caps `TOUR_TIMING_MAX_BYTES` (1.5 MB), `TOUR_TIMING_MAX_SEGMENTS`
  (20 000) and `TOUR_TIMING_MAX_ANCHORS` (2 000), `TOUR_TIMING_FOLDER` and
  the `TourTiming*` types. A timing's wrong shape is an error; a timing
  that no longer fits its text (the text was edited, or it runs past the
  voice) is stale, and a viewer shows the plain text.

- **The parts of a long text shown as typed** (`ar/tour-markdown`):
  `diagnoseTourMarkdown(body, { assetExists? })` gives each part of a body
  that a visitor sees as the characters typed rather than formatted, as
  the reader itself decides it, with the types `TourMdDiagnostic`
  (`kind`, `from`, `to`, `line`) and `TourMdDiagnosticKind`. A code
  box's fence state follows the whole body (a blank line inside a box
  keeps it a box), and a box left open inside a list item or a quote ends
  with its container.

### Changed

- **A GPS anchor waits like a deferred anchor** (`visualization`,
  `createGpsAnchor`): it joins the anchor set of its `arWorldGroup`, so in
  `snap-when-offscreen` a correction above its threshold is held while any
  drawable part of it (children included) is in view at its current pose,
  was in view in the previous frame, or would be in view at its new pose.
  A code-lock release commits it at once, and with an alignment binding
  (`enableArWorldGroupAlignment` before the anchor is created) a frame
  switch opens the same window as for deferred anchors. With that binding
  its target is read from the group's own transform, so under the dev world
  jump it lands where scene-root content of the same point lands. The
  bootstrap, the threshold, `markMovedExternally` and the one-time first
  placement are unchanged; `snap-every-tick` stays ungated. Commits are
  instant, as before. Throws now also for an object that holds an anchored
  object, or that is inside or holds a deferred anchor's root (and
  `deferredAnchor(...).add` for a root holding a GPS-anchored object).

- `visualization/ar-world-group-alignment`: the binding drives the deferred
  anchors under its group right after its alignment step.
- `checkGlbInert` (`ar/tour-media`) reads an image's `data:` URI with
  `utils/data-uri`, strictly: a payload with whitespace or without its
  padding, which plain `atob` accepted, is now an image that cannot be
  found, and refuses the model.
- `ImageHeaderInfo` (`utils/image-header`) is a union on `type` rather
  than one interface: only its `webp` member has `alpha`, and it is
  required there. Code that builds a `{ type: 'webp', width, height }`
  value as an `ImageHeaderInfo` must add `alpha`; code that only reads
  `type`, `width` and `height` is unaffected.
- `TourPin` (`ar/tour-manifest`) is a short text in any of its world
  views (`pin`, `sign`, `edgeHint`, `ground`), as `tourObjects` yields
  it; it was typed as `pin` alone.
- `TourPicture` (`ar/tour-manifest`) is a picture in any of its world
  views (`TourPictureWorldView`), and a free video among the
  `TourObject`s stands in `screen`, `cutout` or `porthole` with its
  `widthM`, as `tourObjects` yields them.
- A video's and a sound's `transcript` and a character's `caption` are
  optional: a blank one no longer fails the write.

- **`downloadBlob` reads its save dialog's rejection through
  `classifyPickerRejection`** (`storage/zip-export`). Its behaviour is
  otherwise unchanged (pinned by `download-blob.test.ts`), except that a
  `null`/`undefined` rejection from the dialog or the write now falls back
  to the anchor download instead of throwing.

- `verify:community-key-lifetime` (runs before every publish): lower the
  minimum remaining key lifetime to 300 days (was 330). The core library
  signs the bundled key for about 365 days, so a framework-only release
  now stays publishable until the last core release is about 65 days old.

### Fixed

- **`checkGlbInert` measures a model's pictures from the bytes three.js
  loads** (`ar/tour-media`). A buffer with a `data:` URI is measured from
  that URI, buffer 0 too, and the binary chunk only for buffer 0 without
  one, as three.js's GLTFLoader reads them; an image's `bufferView` is
  measured before a `uri` beside it. Before, a 4 x 4 header in the binary
  chunk passed while buffer 0's `data:` URI held a 16384 x 16384 picture
  that the phone then decoded (about 1 GiB), past the pixel cap. A buffer
  after the first without a `uri` is now refused: three.js fetches the
  page itself for it.
- **`checkGlbInert` reads a model's lists and buffer names as three.js
  does** (`ar/tour-media`). `buffers`, `bufferViews`, `accessors` and
  `images` must be lists: an object `buffers` holding an http URI under
  key `0` passed, and three.js fetched it on every open. A buffer view's
  `buffer`, and any of its extensions' `buffer` (meshopt), must be a
  whole number; `"0"` made three.js fetch the page. A `data:` URI needs
  the comma three.js's own test requires, or it is resolved and fetched.
- **`checkGlbInert` caps the memory a model's accessors ask for**
  (`ar/tour-media`): at most 64 MiB together, or 8 times the file's
  length when that is more. One accessor without a buffer view
  (`count: 100000000`, `VEC4`, float) made three.js allocate 1.6 GB. An
  accessor whose count, type or component type cannot be read is refused.
- A creator's draft record of a narrated long text reads again
  (`parseTourObject`).

- **`weightedMedian`, `lowerMedian` and `interpolatingMedian` never return
  -0** (`utils/median`). A 0 and a -0 compare equal, so the result's sign
  used to follow the order the samples arrived in; a median of -0 is now 0.

## [1.31.0] - 2026-10-28

> ⚠️ **This MINOR carries breaking changes.** It is numbered 1.31.0 rather
> than 2.0.0 (owner decision, 2026-10-28), as 1.22.0 was. The cost is stated
> plainly: a consumer on `^1.x` gets these changes with no version-level
> warning, among them a `tour.json` reader that refuses versions 1-3.
> **Pin `1.30.0`** if you need the previous tour format.

### ⚠️ Breaking changes

- **`tour.json` version 4: station blocks** (`ar/tour-manifest`,
  `ar/tour-stations`, `ar/tour-blocks`, `ar/tour-story`, new
  `ar/tour-assets` and `ar/tour-fields`). A station holds `blocks` (short text, long text,
  picture, video, audio, model, character, each in a view and at a local
  pose) and `steps` (`show` a block, `choice`, `quiz`); a block no step
  shows is free and stands in the world (`pin`, `plane`, `placed`).
  Every media file is an asset, a captured photo's too, and block ids
  and asset ids are separate namespaces. Removed: `TourItem` and its
  kinds, `tourItems`, `parseTourContentFields`, `parseTourItems`,
  `parseTourQuiz`, `parseTourStepAdvance`, `tourStationRecord`,
  `tourManifestRecord`, `TourStepRecord`, `TourPhoto`,
  `serializeTourStationContent`; `TOUR_MODEL_MIN_SIZE_M` and
  `TOUR_MODEL_MAX_SIZE_M` moved to `ar/tour-blocks`, `parseTourAssets` and
  `TourAsset` to `ar/tour-assets`, and the step, quiz and advance types to
  `ar/tour-story` (all still re-exported by `ar/tour-manifest`). The world
  view (`tourObjects`) is every free block with its geo pose (`TourPin`,
  `TourPicture` with its image asset inline, `TourModel`); a creator's
  draft stores one as a `TourObjectRecord` of format 4
  (`tourObjectRecord`, `parseTourObject`). Versions 1, 2 and 3 are refused
  with `TourManifestOlderFormatError` (the file's `version` on it): no
  migration.
- **No more routing: `order: "branch"`, a station's `next` and a quiz's
  `route` are gone** (`ar/tour-stations`, `ar/tour-manifest`). `TourOrder`
  is `'fixed' | 'any'`; `TourStation.next`, `TourQuiz.route` and the
  `TourQuizRoute` type are removed. A file of a minor this reader knows
  that carries `"order": "branch"` is refused in a sentence a creator can
  act on (the tour lets answers choose the next station, which this
  version no longer does; change its order to fixed or any); from a newer
  minor an unknown order still reads as `any`. A station's `next` and a
  quiz's `route` are unknown fields now: ignored whatever they name, and
  never written. Until a later version brings rules that decide where a
  walk goes, no tour can branch its walk by an answer.
- **A step's content is `TourStep.action`, typed `TourStepAction`**: it
  was `TourStep.block`, typed `TourBlock`. In version 4 the file stores it
  under `action` too, so nothing maps a step on the way in or out.
- **`captureSpots` and its types**: `TourManifest.captureSpots`,
  `TourCaptureSpots`, `TourCapture`, `TourCaptureGeo` and
  `tourCaptureGeos` (all since 1.27.0). A walk's camera captures are debug
  data, never tour content, and no app writes them any more. The reader
  now ignores a file's `captureSpots` like any unknown field (whatever its
  shape), and the writer never writes it.
- **`TourManifestReadOptions.onDropped` hears a `TourManifestDrop`**
  (`TourDetailsDrop | TourStationDrop | TourBlockDrop`) instead of a
  `TourDetailsDrop`: a reader now also reports a station description or
  card image it left out (below), and a block or block field. A handler
  typed for `TourDetailsDrop` alone no longer compiles; narrow on
  `'station' in drop` or `'block' in drop`.

### Added

- **`ar/xr-select-listener`** (deep import; also through `ar`), a new
  module: `startXrSelectListener(onSelect)` hands over every WebXR `select`
  with the tap's target ray, without a hit-test reticle (the Tour Viewer's
  pin taps). `targetRayOf` moved there from the reticle driver, which now
  imports it; its behaviour is unchanged.

- **A placed 3D model**: a free block of kind `model` in the `placed` view
  (`TourModelBlock`; in the world view `TourModel`) names a model asset of
  the tour (a `.glb`) and carries its size in metres, `sizeM`: the scaled
  model's largest side, from `TOUR_MODEL_MIN_SIZE_M` (0.05) to
  `TOUR_MODEL_MAX_SIZE_M` (500), both inclusive. A size outside the bound
  is refused, never clamped; a lenient read (a newer minor) leaves out a
  model whose positive size lies beyond the bound, and nothing that is not
  a positive finite number is a size at any minor.
- **A station's description and card image**: `TourStation.description`
  (the tour description's rule: trimmed, at most 2000 characters; blank
  reads as none) and `TourStation.image` (the id of an image asset of the
  tour, a captured photo's among them). An image whose asset is gone is
  left out and reported through `onDropped` as a `TourStationDrop`
  (`cause: 'station-image-gone'`), and the writer accepts that drop as it
  does the cover's `image-gone`. An image that is not an id, or a
  description that is not text or too long, is left out and reported with
  no cause, as a malformed tour detail is, and the writer refuses it.
  Neither ever fails a read.
- **`TourManifest.tourId`**: an optional id a tour carries in its
  `tour.json`, minted once by the app that first saves the tour and kept
  by every save, so a tour opened from a file keeps one key across saves.
  Read when it follows the one id rule (`TOUR_ID_PATTERN`) and dropped
  otherwise, at every minor; the writer refuses a bad one.
- **`state/position-precision`** (deep import): one judgement, for every
  app, of how precise the position it works with is now.
  `positionPrecision(input)` takes the position the app judges
  (`'aligned'`, `'lone-fix'` or null), `codeHold`, the store's GPS points
  and optionally the lone fix's accuracy and a ceiling, and gives
  `{ source, accuracyM, tooWeak }`: `'code'` (no number) for an aligned
  position a code holds by the app's own statement, `'gps'` with the median accuracy of the latest
  10 DEVICE fixes (a code's synthetic readings never count; a lone fix is
  judged by the worse of that and its own), `'none'` with no position or
  no evidence. Too weak above 25 m (`POSITION_PRECISION_CEILING_M`), and
  always for `'none'` (a fail-safe, not a GPS verdict: branch on
  `source` first). An undefined position reads as null; an unknown kind
  throws. `canTellApart(precision, spacingM, { factor? })` says whether
  it can tell apart two targets that far apart: factor x error length
  within half the spacing, `TELL_APART_FACTOR` 1.5 from a sweep (every
  yes at least 90 % right on an honest raw-fix accuracy report, in a row,
  a square grid and a hex grid of targets), a code judged as 1 m
  (`CODE_HELD_ERROR_M`). Reads no clock.
- **`ar/tour-blocks`** (deep import): the station blocks of `tour.json`
  version 4. Seven kinds (`shortText`, `longText`, `picture`, `video`,
  `audio`, `model`, `character`), each with a `view` from
  `TOUR_BLOCK_VIEWS` and a local pose; caps per text in
  `TOUR_BLOCK_TEXT_RULES`, all counted by one function, `tourTextCount`
  (code points after trimming and collapsing whitespace; UTF-16 units for
  a long text's body), the one count an editor's counter shows.
  `readTourBlocks`, `placeTourBlocks`, `checkTourBlockText`,
  `tourFloorView`, `checkTourBlockIdsUnique`.
- **`ar/tour-story`** (deep import): a version 4 station's story - `show`
  a block, a `choice` whose options jump to a step or continue, a `quiz`
  with no route - read together with its blocks
  (`parseTourStationContent`), and `tourShownBlockIds`, a station's story
  blocks.
- **`ar/tour-station-pose`**: `tourFreeBlocks(station)` and
  `tourObjectBlock(object, pose)`, the free blocks of a station and the
  block a world-view object is.
- **`test-utils/tour-arbitraries`** (deep import): fast-check generators
  of valid tour content (texts at every cap, blocks of every kind and
  view, station contents, version 4 manifests). `fast-check` is not
  bundled: a consumer brings its own.

### Fixed

- **`fast-check` and `vitest` are declared optional peer dependencies**:
  the published `test-utils/tour-arbitraries` imports fast-check and
  `test-utils/browser-mocks` imports vitest, both declared only as dev
  dependencies, so a consumer importing those helpers without them
  installed failed at import. An app that never imports `test-utils/*`
  needs neither. The floors are the versions the framework's own tests run
  on: fast-check 4.9 and vitest 5.
- **The NOTICE links the public repository**: it pointed at a repository a
  public reader cannot open; it now names
  https://github.com/cs-util-com/location-based-webxr, the repository the
  package's `repository` field names.

## [1.30.0] - 2026-10-20

### ⚠️ Breaking changes

- **`tour.json` format version 3** (`ar/tour-manifest`): every pin and
  photo is now an item of a station. `TOUR_MANIFEST_VERSION` is 3 and
  version 3 starts at minor 0. Version 1 and 2 files are not
  migrated: the reader refuses them with words ("this tour is in an older
  format ... it has to be made again"), and a version 2 reader refuses a
  version 3 file the same way ("update the app"), so neither opens the
  other's tour as an empty one. The details below, first written as
  version 2 minor 3, are part of version 3 minor 0.

### Added

- **Stations own their items at local poses** (`ar/tour-manifest`):
  `TourStation.items` holds the station's pins and photos (`TourItem`:
  `TourPinItem` or `TourPhotoItem`), each with a `TourLocalPose` relative
  to the station's geo pose, so a station moves rigidly with all it holds.
  `tourItems(tour)` lists every item in station order.
- **`ar/tour-items`** (deep import): the item types and their parsers
  (`parseTourItems`, `parseTourLocalPose`, `parseTourContentFields`), and
  `TOUR_ITEM_MAX_OFFSET_M`, how far an item may stand from its station per
  axis (10 km, a sanity bound).
- **`ar/tour-station-pose`** (deep import): the conversions between a
  station's frame and the world - `localPoseOf`, `itemGeoPose`,
  `geoPoseRotation` - and the world view a viewer places (`tourObjects`,
  `tourCaptureGeos`).
- **`checkTourTitle` and `TOUR_TITLE_MAX_CHARS`** (`ar/tour-details`): a
  tour's name as an editor takes it - trimmed, non-empty, at most 80
  characters, counted in code points - so every app's name field counts
  alike. The manifest's reader does not apply it (a longer title is kept,
  trimmed).
- **Tour details in `tour.json`** (`ar/tour-manifest`, part of format
  version 3; the checks in the new `ar/tour-details`): an optional
  `description` (at most 2000 characters), `cover` (the id of one of the
  tour's images: a placed photo or an image asset) and `contact` (an
  e-mail address, bare or `mailto:`, or an http(s) link without a user
  name). The details
  are cosmetic, so a reader DROPS a value that fails its check instead of
  failing the tour, and reports it through the new optional
  `parseTourManifest(data, { onDropped })`; the writer leaves out a cover
  whose image went (reported the same way) and refuses any other value its
  reader would drop. `checkTourDescription`, `checkTourContact`,
  `checkTourCover`, `tourContactHref`, `tourImageIds`, `tourCoverEntry`
  and `parseTourDetails` are the
  same checks for an app's own fields and for a later format version.
  `tourContactHref` gives a web link as the URL parser reads it
  (`https:example.org` leads to `https://example.org/`, never relative to
  the page). The manifest's `title` is read trimmed. `ar/tour-archive`
  exports `TOUR_ID_PATTERN`, the one id rule of the manifest's ids, its
  content files and the cover.

- **The cloud slab's aerial strength**, opt-in:
  `SkyAtmosphere.setCloudAerial(strength | null)` and
  `setCloudSlabAerial(slab, strength | null)` (0..1): how much of the
  slab's aerial fade (alpha x exp(-distance / 60 km)) applies, for a page
  that draws the same clouds with another drawer; `cloudSlabMarch` takes
  `aerial` too. The default (1, or null) is unchanged.

- **The clouds' noise evaluated live, per octave**, opt-in:
  `SkyAtmosphere.configure({ cloudNoise: 'tile' | 'hex' | 'live' })` and
  `setCloudNoiseAnchor({ originKm, rotationRad })` / `cloudNoiseAnchor`
  (`visualization/atmosphere/cloud-live-noise.ts`), so no pattern repeats
  within thousands of kilometres. The default stays the baked tile;
  `cloudHex` keeps its meaning. Each octave fades to its mean by the
  footprint (from half a cell to four) while the field keeps its spread,
  so the drawn cover holds to a 16 km footprint.

- **The live noise's fine gain**: `configure({ cloudNoiseFineGain })` and
  the `cloudNoiseFineGain` getter, the amplitude ratio from octave 2 on
  (0.5 by default); more detail at the cloud edges above it, the spread
  and the cover kept.

- **Uniforms** `atmCloudLive`, `atmCloudLattice`, `atmCloudLiveBasis`,
  `atmCloudLiveAmp` and `atmCloudLiveMarchOctaves` in `cloudUniforms`;
  `CloudShadow.sync` follows them; the coverage chunk carries a third
  table (`atmCoverThresholdsLive`) and its fourth argument is now the
  noise mode (0 tile, 1 hex, 2 live).

- **The cloud disc's centre**, opt-in: `setCloudSlabDiscCentre(slab,
{ x, z } | null)`, `SkyAtmosphere.setCloudDiscCentre` and
  `CloudShadow.setDiscCentre` centre the disc on a world point instead of
  the camera (the default, unchanged), so a page can put the volume where
  the view looks. `CloudDiscCentre` and `writeCloudDiscCentre` are
  exported.

- **The cloud slab's reach**, opt-in: `setCloudSlabReach(slab, reach |
null)` and `SkyAtmosphere.setCloudReach(reach | null)` move the slab's
  far fade and march cap out (and scale its mesh to match), so a camera
  high over a wide deck sees the volume toward the horizon, not only
  around itself. The default is the old fixed 14 to 21 km, so a page that
  never calls it draws exactly what it drew. `cloudSlabInterval`,
  `cloudSlabFarWeight` and `cloudSlabMarch` take the reach too;
  `CLOUD_SLAB_REACH` and `assertCloudSlabReach` are exported.

- **`SkyAtmosphere.setObserverAltitudeKm(km)`** and the `observerAltitudeKm`
  getter: the sky follows the observer's height (0 to 100 km) after
  construction, synchronously like `setSun` (globe F2 plan, F2b).

- **`SkyAtmosphere`'s staged rebuild**: the constructor option
  `rebuild: 'staged'`, `stepRebuild()` (returns a `RebuildStage`) and
  `rebuildPending`, for a page that renders every frame. A setter records
  the change and each `stepRebuild()` does one stage (the tables, an
  asynchronous read, the bake into one reused target), so no frame carries
  a whole rebuild. The default `'immediate'` path is unchanged.

- **The cloud slab ends at the scene's depth**, opt-in:
  `setCloudSlabSceneDepth(slab, depth | null)` and
  `SkyAtmosphere.setCloudSceneDepth(depth | null)`; with a depth the march
  stops at the scene and the slab's depth test is off, so a ridge in front
  of a cloud deck no longer hides the cloud in front of it. Without one the
  slab is unchanged. `cloudSlabInterval` gains an optional `sceneM`.

- **The cloud slab and the cloud shadow can take their clouds from a map
  and fade by distance**, opt-in: `setCloudSlabCoverage(slab, coverage |
null)` (the caller defines `float atmCloudCoverageAt(vec2 xz)`; the local
  cover becomes the column's threshold through the noise's quantiles),
  `setCloudSlabRadius(slab, r | null)` (the clouds fade to clear from 0.7 r
  to r around the camera), the matching `SkyAtmosphere.setCloudCoverage`
  and `setCloudDiscRadius`, `CloudShadow.configureMap`, `setLiftM`,
  `setDiscRadiusM` and `setCover`, the shared module `cloud-coverage.ts`
  (`cloudCoverThresholds`, `cloudThresholdForCover`, `cloudDiscThreshold`,
  `CLOUD_COVERAGE_GLSL`, `withCloudCoverage`), and `cloudSlabMarch`'s
  optional `thresholdAt`. Without them the slab and the shadow are
  unchanged.

- **`AtmosphereDevice` gains two OPTIONAL members**,
  `beginSkyViewRead()` (with the `SkyViewRead` type) and
  `bakeEnvironmentReused(scene)`; an existing implementation keeps
  compiling, and the staged rebuild falls back to the synchronous read and
  a new target per bake without them.

### Changed

- Requires `gps-plus-slam-js` ^1.26.2. In 1.26.2 a solve that stores a QR code sighting's votes keeps the code's rotation against the compass cold start when those votes span 5 m or more (see that package's changelog). `buildQrGpsVotes` stamps each call with `Date.now()`, and the core treats votes sharing one timestamp as one sighting: give each code's sighting its own call.

- **The slab reads its noise through its footprint**
  (`atmCloudNoiseFootprint`); the tile's level of detail is unchanged,
  and live, the march reads the five coarsest octaves (the two finest
  cost 7 % of the volume pass for 0.09 % of the variance).
  `cloudCoverThresholds` and `cloudThresholdForCover` take a
  `CloudNoiseMode` as well as the old boolean.

## [1.29.0] - 2026-10-15

### Added

- **`needsNoGps` in `tour.json`** (`ar/tour-manifest`, format version 2,
  minor 2): an optional `needsNoGps: true` marks a tour whose printed
  codes place it on their own, so a viewer can skip the location
  permission entirely. `TourManifest.needsNoGps?: true`; `false` and
  absent read the same and are not written. `TOUR_MANIFEST_MINOR` is
  now 2: a tour carrying the flag is written at minor 2, so an older
  writer refuses to save it rather than drop it, while an older reader
  opens it and ignores the flag. Tours without it are written as before.
- **A codes-only mode for `enable()`** (`ar/enable-gps-ar`):
  `EnableGpsArConfig.location: 'none'` requests no location permission and
  starts no GPS watch, while AR and the other watches start as before - for
  an app whose content is placed without the device position, for example
  by scanning printed QR codes, so a visitor who declines location can still
  use AR. `onGpsPosition` is then never called, even when set.
  The default (`'required'`) is unchanged; an unknown value fails
  `enable()`.

## [1.28.0] - 2026-10-14

### Added

- **`OccluderSinkHandle.triangleCount()`** (`visualization/occluder-sink`):
  the mesh's triangle count, 0 once disposed, for a readout (Tour Viewer
  follow-up F17). A required member: a handle built by hand (a test fake)
  needs it too.

### Fixed

- **An occluder mesh result from before `clear()` is dropped**
  (`visualization/occluder-sink`): a worker result requested before a clear
  (a tracking restart) arrived after it and put the old mesh back, so a
  raycast against the mesh could pick a surface from before the restart
  (Tour Viewer PR #609 review).
- **`downloadBlob` and `syncToExternalZip` abort a failed write**
  (`storage/zip-export`): both wrote through the save picker or the external
  handle without `abort()`, so a failed write left the writable open, holding
  the lock and the temporary file. They use `writeFileOrAbort`
  (Tour Viewer M6 E2 plan review #7).
- **`copyWithFeedback` never rejects** (`utils/copy-with-feedback`): a
  hook that throws is logged as a warning and the copy's outcome stands.
  1.27.0 rejected then, and its call sites discard the promise, so the
  throw was an unhandled rejection (Tour Viewer follow-up F17).

## [1.27.0] - 2026-10-13

### Changed

- **The print PDF packs a grid of codes** (Tour Viewer polish round): a
  10 cm check bar, a request not to scale the page, and optional poster
  text per code - a title, an explanation and a call to action, scaled to
  the code and fitted to its width (`utils/qr-payload/qr-print-pdf`, with
  the text metrics of `utils/qr-payload/pdf-text`). An empty caption draws
  nothing.
- **A failed `initAR` leaves nothing behind**, so AR can be retried, and
  neither it nor the AR controller's rollback tells the app that a session
  ended.
- **A packed depth grid is at most 64 x 64**, the largest any app records.

- **Recorded depth samples are written packed, and every action file is
  compact JSON** (scan pass S2). `writeAction` writes a
  `recording/recordDepthSample` whose grid the packed form holds exactly
  with `points: []` and a `grid` (float32 depths and byte colours,
  base64url): about 18x smaller per sample. `loadActionsFromEntries`
  unpacks it, so every reader of a recording sees the action as dispatched.
  A reader built before this release reads such a sample with no points.
  New: `storage/depth-sample-codec` (`packDepthAction`,
  `unpackDepthAction`).

- **The alignment maturity floor is 40 m of session GPS extent, not 80 m**
  (owner decision D34, 2026-10-04). The QR mint's
  `QR_MINT_MATURE_GPS_EXTENT_M` is now an alias of `MATURE_GPS_EXTENT_M`
  (40): a code matures on shorter walks, at 1-2 degrees more p90 heading at
  2 % drift.
- **Zip reads are capped** (tour kit K0): the transport size, the number of
  entries, the size of a single read of the central directory, and the bytes
  actually inflated per entry and per archive are bounded;
  `loadActionsFromZip` counts the bytes it inflates. A refusal names its
  cause.
- `qrMintHeadingMarker` is now exported from `ar/qr/qr-anchor-mint` (D31's
  marker, reused by the Tour Viewer's re-mint).
- **`disposeObject3D` frees every texture of a material** (tour kit K4
  review R12), not only `.map`: normal, roughness, emissive and every other
  `Texture`-valued property, each texture once. `ShaderMaterial` uniforms
  stay with the caller.
- **`checkGlbInert` measures every image inside a model** against the tour
  image cap, and `decodeFrameTexture` takes a `maxPixels` option (tour kit K4
  review R2).

### Added

- **`utils/drive-file-id`** (deep import): the one Google Drive file-id
  parser (`driveFileId`), used by the launch URL's short form and the Tour
  Viewer. The launch dispatcher reads the short form `?qr=D/<id>`; its
  writer stays off (`allowDriveShortForm`).
- **`visualization/occluder-sink` and
  `visualization/occluder-mesh-worker-client`** (deep imports, moved here
  from the RecorderApp): the persistent occluder's mesh, off-thread mesher
  and teardown in one handle (`createOccluderSink(parent, options, {
createWorker })`, `createOccluderMeshWorker(createWorker)` - the app
  supplies its own worker). `occlude: false` keeps the mesh as a hidden
  pick target; `handle.mesh()` exposes it for a raycast.
- **The hit-test reticle can follow a surface:** `startHitTestReticle`
  takes `surfacePick` (a point and normal, falling back to the hit-test
  when it returns null or throws), and `updateReticleAtSurface` lays the
  ring flat on a world point and normal. `SurfacePoint` is exported from
  `ar`.
- **`utils/copy-with-feedback`** (deep import): copy to the clipboard
  from a button with a busy state and the real outcome, the write run
  inside the promise chain so a missing clipboard fails instead of
  sticking.

- **`state/alignment-maturity`** (deep import, new; owner decisions D33,
  D34), and the GPS anchor's `startup: 'mature-alignment'`: the floor
  `MATURE_GPS_EXTENT_M` and the pure pick "the first mature alignment at or
  after a moment" (`openMatureAlignmentPick`, `advanceMatureAlignmentPick`,
  `isMatureAlignment`, `checkMatureGpsExtentM`), shared by the QR mint
  tracker, the Tour Viewer's authoring settle and `createGpsAnchor({
startup: 'mature-alignment', getGpsExtentM, matureGpsExtentM? })`, whose
  object is fixed through that alignment and untouched while it waits
  (`settleNow()` when the session ends first). `'median'` stays the
  default. `createGpsExtentTracker` now skips a fix without coordinates
  instead of throwing.
- **The tour kit's format and checks** (K0, K1): the v2 tour content schema
  (`ar/tour-stations`), `tour.json` format version 2 with migration
  (`ar/tour-manifest`), the media allowlist and `.glb` inertness check
  (`ar/tour-media`), the signed `manifest.json` and its Ed25519 signature
  (`ar/tour-signed-manifest`, `ar/tour-signature`), `utils/did-key`,
  `utils/base58btc`, `utils/sha256-hex`, the capped zip helpers
  (`storage/archive-limits`, `storage/capped-zip-entries`,
  `storage/capped-response-body`, `storage/byte-counting-stream`), an
  `acceptLocalCopy` hook on `openRemoteArchive`, and
  `loadActionsFromEntries`.
- **Image sizes from the header** (tour kit K4 review R2): `imageInfo` and
  `imageInfoOfBlob` read the width and height of JPEG, PNG, WebP, GIF and
  AVIF images without decoding them; `TOUR_MAX_IMAGE_PIXELS` (4096 x 4096)
  and `checkImageWithinCap` refuse a tour image over the cap before it is
  decoded.

## [1.26.1] — 2026-10-04

Requires `gps-plus-slam-js` ≥ 1.26.0. The version matches the core library's 1.26.1; 1.25.x was never published.

### ⚠️ Breaking changes

- **`QrVoteBudget` gains a required `isSpent(text)`**: whether a code is at the
  budget's own cap, so an app can skip the fused-pose solve for a code that can
  no longer vote.
  - **Migration:** code that implements or stubs `QrVoteBudget` adds it
    (e.g. `isSpent: (text) => spentFor(text) >= cap`); code that only uses
    `createQrVoteBudget` is unaffected.
- **`QrDetectionEvent` gains a required `intrinsics`** (QR near-frontal
  pose plan, M3b b3): the intrinsics of the buffer the corners came from, so
  the fused QR window can re-solve several detections jointly.
  `QrTrackingController` fills it from `getIntrinsics(image)`.
  - **Migration:** code that BUILDS a `QrDetectionEvent` itself (as the QR
    demo does) adds the intrinsics it solved with; code that only receives
    the event is unaffected.
- **`engines.node` raised from `>=22.15.0` to `>=26.0.0`**
  (owner decision 2026-09-08). Installing on the Node 22 and 24 LTS lines
  is no longer a supported configuration.
  - **Why.** The consumer floor and the development line were split on
    2026-09-07 so a toolchain pin would not push consumers off an LTS
    line (PR #431 review). But nothing then ran the package at the lower
    floor: everything that builds, tests and publishes it runs Node 26. That made `>=22.15.0`
    an untested assertion whose failure mode is a syntax form or built-in
    reaching `dist/` and breaking only in a consumer's install.
  - **In practice** `engines` is a warning, not an error, for npm and pnpm
    at default settings; an out-of-range install still succeeds unless the
    consumer sets `engine-strict`.
  - **Worth knowing:** Node 26 does not itself reach LTS until October 2026.
  - `devEngines` is removed as redundant.

- **Camera frames now carry the camera pose and time of their capture**.
  `ArSessionCallbacks.cameraFrame.onFrame`,
  `QrTrackingController.offerFrame` and `QrDetectionController.offerFrame`
  take a `CapturedCameraFrame` (`{ image, cameraPose, capturedAtMs }`)
  instead of a bare `RgbaImage`, and `getCameraPose` is removed from both
  `QrTrackingControllerConfig` and `QrDetectionControllerDeps`.
  - **Migration:** pass the frame from `cameraFrame.onFrame` straight to
    `offerFrame`, and delete the `getCameraPose` option. Code that needs the
    pixels reads `frame.image`. The raw QR records' `timestamp` is now the
    frame's `capturedAtMs` (epoch ms on the depth sampler's clock); the
    tracking controller's `onDetection` timestamp is still the lock time.
  - **Why.** A detection's corners describe the pixels of ONE frame, so the
    pose they are solved against must be that frame's. The old
    `getCameraPose` was read after the asynchronous decode, so the solved QR
    pose trailed the pixels by one decode latency. The session now pairs the
    pose with the pixels at capture, and delivers no frame without a pose.
- **`QrDetectionController` and `QrTrackingController` gained a required
  `isBusy()`**: true while a detect is in flight - the camera source's capture
  veto. Callers are unaffected; code that IMPLEMENTS or stubs either interface
  must add it (e.g. `isBusy: () => false`).

### Fixed

- **Cloud shadows on the ground are the same from every viewpoint**
  (owner bug report 2026-09-28): with a low sun a shadow weighted by how
  much of the cloud the camera's sky draws vanished, and came back when
  the camera moved toward the sun. `CloudShadow` now shades a ground point
  by its cloud column toward the light alone. `CloudShadowUniforms` no
  longer has `atmShadowCloudAnchored` and `atmShadowCloudFarFadeM`, and a
  `CloudShadowSource` no longer needs `atmCloudAnchored` or
  `atmCloudFarFadeM`.

- **`mintQrAnchorFromSightings` no longer mints an arbitrary heading, or a
  poor position, when a recording starts at the code.** Each sighting used
  to be composed through the alignment as it stood at that sighting (plan
  DEC-3), and right after Start Recording that alignment has no walk behind
  it, so its yaw is arbitrary: 72 degrees heading error p50 and, for a code
  seen only at the start, 2.9 m, on a synthetic sweep against the real
  solver (M3a measured 89 degrees). Every sighting is now placed through ONE
  alignment: the new optional `currentAlignment` (with its `segment`)
  when it is in their segment, else the newest sighting's own snapshot.
  Same sweep: 1.0-4.9 degrees p50 from 30 m walks up (7-10 at 15 m) and
  1.3 m. The owner superseded DEC-3 for this on 2026-10-02.
  - **Which alignment to pass (owner decision D28, revised 2026-10-02):**
    the FIRST MATURE alignment at or after the code's last sighting,
    maturity being 80 m of session GPS extent; before maturity the
    alignment at save; after a tracking restart the one the code's segment
    closed with. `createQrMintAlignmentTracker` (new) keeps that per code
    from the sightings and alignment changes a caller reports, and
    `createGpsExtentTracker` (new, `state/gps-extent-tracker`) supplies the
    extent. Passing the alignment at save for every code (shipped first)
    made a code seen mid-recording and then walked away from inherit all
    SLAM drift after its sighting: 8.6 m p50 at 500 m away with 1 % and
    1 degree per 100 m (19 m at 2 %, 2 degrees), against 1.1-1.7 m through
    the first mature alignment, which keeps the start-at-code fix (a short
    walk never matures, so it is the alignment at save there).
  - **Behaviour changes beyond the numbers:** the level's
    `alignmentSampleCount`, zero and GPS accuracy come from that alignment,
    so a code seen only before the third GPS fix is minted when the
    session's alignment has matured instead of being refused; every
    sighting counts as placed (`sightingCount` equals `sightingsSeen`).
    The position's recency weighting is unchanged; with one alignment it
    no longer has DEC-3's reason, and in the sweep it changes nothing
    measurable.
  - **Added for it:** `QrMintAlignmentNow` (with an optional
    `gpsExtentM`), `QrSightingAccumulator.currentSegment()`,
    `createQrMintAlignmentTracker` with `QR_MINT_MATURE_GPS_EXTENT_M`
    (`ar/qr/qr-mint-alignment-tracker`), and `createGpsExtentTracker`
    (`state/gps-extent-tracker`).
  - **Migration:** none required; a caller that passes no
    `currentAlignment` gets the newest sighting's snapshot for every
    sighting. A caller with a live session should pass the alignment
    `createQrMintAlignmentTracker` picks for the code (the Recorder does).
  - **Existing levels are not re-minted.** The mint runs only on a live
    recording's crash-safety syncs and final save; replaying never
    re-mints, so a `qr/<id>.json` written before this fix for a recording
    that started at its code keeps its wrong heading. Whether a re-mint
    path is wanted is open:
    `docs/2026-10-02-1551-qr-level-re-mint-path-followup.md`.
  - **Deprecated:** `QrAnchorQuality.sightingsSeen`, now always equal to
    `sightingCount`; it is in no level schema and goes in the next
    breaking release.
- **A recording's track and coverage count device fixes only.**
  `loadGpsPathFromBlob` (the replay preview's track, the Recorder's legacy
  coverage backfill) and `buildSessionMetadataRecord`'s `h3Cells` leave out
  synthetic QR votes and readings with an unknown source stamp (the core's
  `gpsPointSourceOf`). A scanned code's votes sit up to 30 m along its face,
  where nobody walked, so they drew a walk that never happened and put the
  tour on map cells it never touched. `actionCount` still counts every GPS
  sample.
- **`OcclusionMesh` keeps vertex normals on the shared geometry while a
  shadow receiver is attached, in every debug style.** A receiver compiled
  while normals were present drew no shadow after a remesh under the
  `'wireframe'` or `'off'` style (three does not rebuild a program when the
  normal attribute disappears), so AR ball shadows vanished with those
  skins. Without a receiver, `'off'` and `'wireframe'` stay normal-free.
- **`rebindTrackingStore` keeps the host's tracking callbacks alive**:
  a mid-session store swap (the recorder's, on every Start Recording) now
  MOVES the phase subscription to the new store instead of only tearing it
  down, so `onLost` / `onRestarted` / `onRecovered` keep firing for the
  rest of the session, and the reference space's reset lands in the current
  store instead of the orphaned one. Apps that rebind get their restart
  handling back mid-session (for the recorder: restart actions recorded,
  alignment re-basing, QR frame resets, loss warnings).

### Added

- `SkyAtmosphere.cloudShadowToward(point)`: the share of the sun reaching
  a world point through the clouds as `CloudShadow` shades the ground (the
  column toward the sun alone, the same from every viewpoint), the CPU twin
  of the cloud shadows.
- `utils/percentile`: `nearestRank`, `nearestRankPercentile` and
  `percentileOfSorted`, the framework's one nearest-rank percentile. A
  decimal `p` gets its exact rank (`0.07` of 100 values is rank 7, not 8).
- `utils/frame-times`: `createFrameTimes(capacity)`, the live frame-time
  ring with p50 / p95 / p99 / max (moved from OsmDemo).
- The frame recorder's pure parts, read from source by the design
  system's globe lab (not package entries): `utils/frame-histogram`,
  `utils/frame-attribution`, `utils/frame-target`, `utils/frame-run` and
  `utils/frame-run-report`.

- **`guardSlidersIn(root)`** in `utils/slider-scroll-guard`: one install per
  page (`guardSlidersIn(document)`) guards every range input, including ones
  built later, against touch scrolling (owner report 2026-09-30: a vertical
  swipe starting on a slider edited it). It listens in the capture phase, so
  it no longer has to be registered before the page's own listener, and a
  second install on the same root is shared. Also exports
  `SLIDER_GUARD_TUNING` and `SliderGuardTuning`; the `tuning` parameter
  exists for measurements, pages keep the default.
- **The sun through clouds** (`SkyAtmosphere.configure({ sunThroughClouds:
{ discExponent, aureole, silverLining } })`): the sun disc behind a cloud
  keeps T^k of itself, and thin cloud glows around the sun (a narrow
  aureole and a broad silver lining), each switched on its own; all off by
  default; the glow stays out of the environment bake.
- **`CloudShadow`** (`visualization/atmosphere/cloud-shadow.js`): a chained
  material patch that dims every directional light by the cloud column
  toward it, only where the sky draws the cloud, drifting with the sky's
  clouds.
- **Water polish** (`visualization/atmosphere/water-polish.js`;
  `new WaterSurface({ polish })` and `WaterSurface.configurePolish(values)`):
  six switchable shading tricks on top of any wave set (`lostVariance`,
  `sunSize`, `fresnelDamp`, `antiTiling`, `gusts`, `body`), each compiled in
  only when on; with every switch off the water is unchanged (same program
  key, source and uniforms). New read-backs `WaterSurface.polish` and
  `WaterSurface.polishUniforms`, and the module's TS twins.
  - A malformed `polish` or an out-of-range `configurePolish` value throws a
    `RangeError`. `lostVariance`, `antiTiling` and `gusts` also throw a
    `RangeError` with a custom `slopeGlsl` that lacks the wave set's one
    `void waterWave(...)` with one `slope += ...` statement.
  - With `lostVariance` on, `WaterSurface` holds its distance roughness ramp
    at `roughnessNear`, so far water is no longer roughened twice;
    `waterRoughnessAtDistance(distanceM, polish?)` takes the switches.
    `configurePolish` throws a `RangeError` for a parameter set that is not
    an object.
- **`SkyAtmosphere.cloudTransmittanceToward(point, viewer?)`**,
  `SkyAtmosphere.cloudUniforms`, `cloudNoiseSample`, and the column model
  module `cloud-column.js` (`cloudColumnDrawn`,
  `cloudColumnTransmittanceToward`; the slab's `cloudSlabCumulativeM`,
  `cloudSlabThresholdThicknessM` and `cloudSlabThicknessM` moved there and
  are re-exported from `cloud-slab.js`).
- **A QR level marks a code whose heading is uncertain** (owner decision
  D31, 2026-10-02): `QrMintQuality` gains the optional
  `alignmentGpsExtentM` (the GPS extent of the alignment the code was
  composed through) and `headingUncertain` (`true` under
  `QR_MINT_HEADING_UNCERTAIN_EXTENT_M = 10` m, new export of
  `ar/qr/qr-anchor-mint`). `mintQrAnchorFromSightings` stamps both when the
  `currentAlignment` it places the code through carries a `gpsExtentM`.
  The code is still written. Measured on the start-at-code `extent` sweep:
  the marker catches 74 % of those short-walk codes, whose heading is 13.8 /
  88 degrees p50 / p90 against 3.4 / 8 for the rest.
  - **Absent means unknown:** levels minted before this, and mints without
    an extent, carry neither field; a reader must not default
    `headingUncertain` to `false`. Readers that do not know the fields
    ignore them, so no migration is needed. The Tour Viewer does not read
    them yet.
- **`recordGpsEventBatch` and its `RecordGpsEventBatchPayload` type are
  re-exported** from `gps-plus-slam-app-framework/state` (and the package
  root), beside `recordGpsEvent`: several GPS observations with ONE alignment
  update (`gps-plus-slam-js` 1.26.0; the framework now requires `^1.26.0`).
  The Tour Viewer sends its code votes and each device fix together with its
  keep-alive ring this way.
- **Every reader of a recording handles the batch**, so a fix inside one
  never vanishes. Through the new `utils/gps-event-actions`
  (`recordedGpsEventPayloads(action)`: the GPS payloads of either action, in
  order; `GPS_EVENT_ACTION_TYPES`):
  - replay pacing (`extractActionTimestamp`) paces a batch by its first
    event with a finite time - unpaced, a recording of batches replayed with
    no pauses;
  - the track preview (`loadGpsPathFromBlob`) reads every event of a batch;
  - the tracking-quality listener reacts to a batch like to one fix (one
    solve, at most one snapshot), so a session fed by batches keeps its
    report - and the placement trigger that reads it - moving.
- **`createGpsPositionHandler({ recordFix })`**: an optional router for the
  built fix, called after the session zero is set instead of
  `store.dispatch(recordGpsEvent(payload))`, for an app that records other
  observations with the fix in one solve.

- **Session-spanning recordings: `persistWhile` and `continuousActionIndex`**
  on `createSlamAppStore` (passed through to `createPersistenceMiddleware`,
  which takes them too). `persistWhile: () => boolean` REPLACES the
  `isRecording` gate: an action is persisted exactly when the predicate is
  true after the reducer ran, so the reset dispatched after `endSession` and
  anything dispatched outside a session are written as well.
  `continuousActionIndex: true` stops the action numbering from restarting at
  `startSession`, so a second session no longer overwrites the first one's
  files. Both are optional and off by default; without them the store behaves
  exactly as before. For a recording that outlives the app's sessions (the
  Tour Viewer's troubleshooting recording, one session per AR entry).
- **`createSessionInDirectory(parent, timestamp)`** on
  **`storage/opfs-storage`** (deep import): `createSession`'s folder layout
  (`actions/`, `images/`) and same-second name probe in a parent directory
  the caller owns, instead of the Recorder's `sessions/`. `createSession()` is
  now that call on `sessions/`, unchanged in behaviour. Both apps share one
  origin, so a second app's recordings need a folder of their own.
- **`storage/session-metadata-record`** (deep import, a new subpath):
  `buildSessionMetadataRecord`, `writeSessionMetadata` and `sanitizedPageUrl`,
  the builder of a recording's `session.json` (`odomCoordVersion: 5`, the H3
  coverage, the build stamp), moved here from the RecorderApp so a second
  writer agrees with it on the coordinate era. The build info is
  injected (`getBuildInfo`, which may throw: that drops only the `build`
  field), and `pageUrl` is left out rather than `undefined` when absent.
- **`utils/build-info`** (deep import): `getBuildInfo()` and `BuildInfo`, the
  reader of the five build constants a Vite `define` block injects, moved
  here from the RecorderApp. The block itself is built by the framework's
  node-only `scripts/build-metadata-define.mjs`, which the RecorderApp and
  the Tour Viewer import from their Vite configs (it is not published).
- **`utils/locate-state`** (deep import, not on the root export surface):
  the behaviour every "my location" button shares, moved here from the OSM
  demo so the globe lab's pin uses the same contract. `LocateState`,
  `labelFor`, `locateAdvice`, `stateForError`, and `locateOnce`, one
  position request that never rejects for anything the browser does (a
  failure resolves as a state; the browser timeout bounds it, so a caller
  that must not wait should make locating cancellable). The OSM demo now
  imports it; its behaviour is unchanged.
- **`ArShadows.mapRenders()`** reports how many shadow-map renders the rig
  has requested, for diagnostics (the PhysicsDemo's status line shows it).
- **`createQrParallaxSizeTally` and `measuredSizeOffer` on `/ar/qr`** (QR
  size consensus plan S3a): one counting rule for parallax sizes (turning
  and refused windows kept out, independent windows apart) and the rule for
  offering a measured printed size in place of a typed one (three
  independent windows past 2 % on one side). `estimateQrSizeFromParallax`
  also reports its window's time span, and caches each view's solve on its
  corners, so re-reads after each detection solve only the new one.
- **`estimateQrSizeFromParallax` on `/ar/qr`**: a code's printed size from its
  views at different camera positions - no depth sensor needed. It refuses views
  that carry no scale (standing still, walking straight at the code, a small
  step, a code small on screen). Not yet wired into any app.
- **`utils/debug-flag`** (deep import): `debugUiEnabledFromSearch`, the
  apps' `?debug=1` reader, moved here from the RecorderApp so the
  TourViewer reads the flag by the same rule.
- **`createFusedPoseTally` on `/ar/qr`**:
  the lock counts of one stream of fused QR pose results - stable, each
  `notStableReason`, empty (`unknown`) results, locks with ignored native
  entries, and re-reads (same epoch, equal newest timestamp), which count
  nothing else. The QR demo's `?qrperf` report and the TourViewer's debug
  readout share it.
- **`createFusedQrPoseSource`'s `onEvaluated` receives the code text** as
  a third argument (additive), so an app can keep per-code counts.

- **AR shadows on the reconstructed room**:
  `createArShadows({ renderer, light, getOccluder })` makes the current
  `OcclusionMesh` receive virtual shadows automatically whenever the renderer's
  shadow map is on and a light casts (not under VSM). It shows a flat fallback
  plane while there is no mesh, and re-renders the map only while casters move.
  `OcclusionMesh` gains the `shadowReceiver` option and `setShadowReceiver`; the
  occluder itself never casts. `createShadowPlane` is the shared shadow-only
  receiver. Without a casting light nothing changes.
- **A custom wave set for the water surface**: `new WaterSurface({ slopeGlsl })`
  replaces the six built-in waves with a GLSL `waterSlopeAt(vec2 p, float t)`,
  which the look-dev page uses for the water candidates. Each slope compiles to
  its own shader program. GLSL that does not define `waterSlopeAt` throws a
  `RangeError`. The default is unchanged.
- **The QR motion detector**: `measureQrMotion(entries, options?)` and
  `createQrMotionTracker(options?)` on `/ar` tell, per code and
  independently, whether it is being MOVED (the newest view's own position
  against the others') and TURNED (its corner error at the others'
  rotation): `still`, `moving`, `turning` or `moving+turning`, each
  confirmed after 4 consecutive detections, with speeds and the time it
  has been still since. The thresholds are provisional until measured on a
  phone. Also on `/ar`: `viewErrorAtRotationPx`, and
  `QrMultiViewPoseResult.viewPositions` (each view's own position).
  `createFusedQrPoseTracker` runs it by default (`motion: false` switches
  it off) and reports it as `QrFusedPose.motion`: while the code is moved or
  turned the fused pose is `measuring` (the app shows the raw pose), and
  once it is still again only the views since then are fused. Until the
  motion is confirmed the stable pose can trail it for up to 3 detections.
  New option `sinceMs` on `selectFusedWindow` / `evaluateFusedQrPose`.
- **The TourViewer votes and mints with the FUSED QR pose** instead of the
  average of single-frame poses, without a replay measurement (no usable
  recordings existed). New: `createFusedQrPoseSource` on `/ar/qr`
  (and deep-importable), one fused tracker per code over the entries an app
  reads - the QR demo's former local copy, now shared. Behaviour
  changes for the TourViewer: after a tracking restart the old frame's
  detections stop counting (the entries are per frame epoch); the 3 cm
  translation-spread gate is gone (position agreement is policed by the
  motion detector); a gap of more than 4 s between two detections starts a
  new window; no vote while the views' fit exceeds 1.5 px (2.25 px to stay
  stable; about 30 % of locks on a wall code in one demo run -
  provisional, it depends on `maxFitPx` and the capture resolution), while
  the views disagree (fallback), while the code moves, or after 1 s of only
  native-order frames; the creator's status line names what the fused
  pose waits for; a code's budget-spent locks are not evaluated; a level
  lookup that finishes after the session ended is dropped.
- **Raw QR records carry the corner-order source**:
  `RawQrObservation.orderSource` (the thin producer) and
  `orderSource` on the tracking controller's raw callback; the recorder
  stores it in both modes, so a replay can ignore native-order frames of an
  ordered code. Recordings made before carry none.
- **`dispose()` on the QR controllers and the detection scheduler**:
  `createQrTrackingController`, `createQrDetectionController` and
  `createDetectionScheduler` stop for good - a decode or level fetch still in
  flight reaches no callback. Before, an AR session ended mid-decode let one
  late lock record a dead-frame detection into the next session and reset status
  lines, and in the recorder's level mode (network fetch, ungated raw-pose
  votes) cast votes. `reset()` cannot do this. The TourViewer and the recorder
  now call it at session end.
- **A QR code's native-order frames no longer reach its fused pose or its motion
  reading once its corner order is known**. A detection in the detector's own
  corner order is 90 or 180 deg wrong whenever the code is rolled past 45 deg in
  the image; six of eight such frames agreed on a STABLE pose 90 deg off, and a
  run of them could read as "turning" on a still code (one frame gives a single
  candidate, never a confirmed turn). `ignoreNativeWhenOrdered` drops the
  `native` entries of the run ending at the newest detection when that run holds
  a `finder` or `memory` one; `selectFusedWindow`, the motion detector and the
  fused tracker apply it. Entries without a source (old recordings) and
  all-native runs are kept. New: `QrFusedEntry.orderSource`,
  `QrDetectionEvent.orderSource` (filled by the tracking controller),
  `QrDetectionEntry.orderSource` (handed on by `selectQrFusedEntries`),
  `QrFusedPose.nativeIgnored`, and `notStableReason` `order`: after 1 s of only
  ignored native frames the stable pose is withdrawn, since the code may have
  moved meanwhile (native frames start where the chain ends - typical of a
  hand-held move).
- **The corner order is chained frame to frame**: when the finder patterns
  cannot be read, a detection takes the cyclic shift closest in roll to the
  code's last known order (a finder frame or an earlier chained one) instead of
  the detector's own image order, which relabelled the corners - the 90/180 deg
  pose flips of the field tests. The chain ends after a gap over `memoryMs` (500
  ms, now the max gap between detections, not a lifetime), a roll over
  `maxRollDeg` (30 deg), a centre jump over `maxJumpEdges` (1.5 edges) or a
  capture-size change; on a finder frame that follows a chained one,
  `QrDetection.orderAudit` says whether the chain would have agreed. Non-finite
  or non-positive options fall back to the defaults.
  `createCornerOrderCanonicalizer` gains those options and an injectable
  `orderFrame`.
- **Where a QR detection's corner order came from**:
  `QrDetection.orderSource` - `finder` (the finder patterns),
  `memory` (the order carried by the chain) or `native` (the
  detector's own order) - and `CornerOrderResult.source`; type
  `CornerOrderSource` on `/ar`. A `CornerOrderer` now returns `{ corners,
source }` instead of the corners alone (unreleased API).
- **The code's size on screen, and why a fused pose is not stable**:
  `meanEdgePx(corners)` on `/ar`;
  `QrMotionSignals.newestEdgePx`, `QrFusedPose.edgePx` (the window's median)
  and `QrFusedPose.notStableReason` (`views` | `fit` | `fallback` | `motion`,
  null when stable) - so field tests can judge every pixel threshold
  against the code's size before any threshold becomes size-relative.
- **`selectQrFusedEntries(state, text)`** on `/state` (QR near-frontal pose
  plan, M3b b3): a marker's detections of the current frame epoch as
  fused-window entries, cached per detections array and epoch; raw entries derive their intrinsics from the projection
  matrix. `QrDetectionEntry` gains an optional `intrinsics`.
- **A frame epoch in the `qrDetected` slice**: `state.frameEpoch` moves on an
  odometry restart or loop closure that reaches the store (the recorded gpsData
  actions, the session's `tracking/clearLastRestartedPayload`, or the new
  `qrFrameChanged()`; not every app delivers one yet), and `recordQrDetection`
  stamps each entry's `frameEpoch` from it, so the fused QR window never
  combines detections from two coordinate frames. `isQrFrameChangeAction(type)`
  names the actions. Stored entries gain the field; state without it reads as
  epoch 0. `recordQrSizeEstimate` now keeps the marker's detections array
  instead of copying it.
- **The fused QR pose window**:
  `evaluateFusedQrPose(entries, options?, previous?)`, `selectFusedWindow` and
  `createFusedQrPoseTracker` on `/ar`. The window is the newest run of
  detections in one tracking epoch without a long time gap (and, optionally,
  near the newest raw position; the entries carry a `frameEpoch`); its rotation
  comes from the joint multi-view solve, with today's averaging as the fallback
  when the views contradict each other. `stable` needs enough views and a good
  median per-view fit, with hysteresis. The tracker solves once per new entries
  array. Nothing calls it yet (M3b b2-b6); the fit thresholds are set from
  rendered walks and still to be checked against a phone's corner noise.
- **The AR scene's lights are named**: `SCENE_NODE.AMBIENT_LIGHT` and
  `SCENE_NODE.SUN_LIGHT` (the directional light fixed at (0, 10, 5)), set by
  `createSceneHierarchy`, so an app finds them with `getObjectByName` instead of
  by type.
- **One QR code rotation from several views**:
  `solveQrPoseMultiView(views, sizeM, options?)` on `/ar` solves a static code's
  world rotation jointly over detections from different camera poses, which a
  single near-frontal frame cannot pin down (its tilt, and its mirror flip).
  Returns the rotation, the mean of the views' own positions, the RMS corner
  error, a tilt uncertainty (`tiltSigmaDeg`) and the work done; `null` on
  unusable input. Pure and synchronous; nothing calls it yet (the tracking
  wiring is M3b). Also `realIppeCandidates(H)`: the IPPE candidates that can be
  the true pose.
- **The shadow-casting sun light**: **`visualization/sun-shadow`** (deep import):
  `createSunShadow({ light })` drives a `DirectionalLight` from the rig and
  re-renders its shadow map only when the rig says so; `enableSunShadows`
  turns shadow maps on before the first frame.
- **The sun-shadow rig**: **`visualization/sun-shadow-rig`** (deep import),
  pure: the sun light's pose and shadow-camera bounds (`sunShadowPose`), when to
  re-render the map (`shadowNeedsUpdate`), the display opacity for a
  transmittance (`shadowOpacity`) and the elevation floor (`sunShadowActive`).
- **A cloud layer to fly through**:
  `SkyAtmosphere.configure({ cloudMode: 'sheet' })` draws the clouds on a
  camera-following disc 2 km up (the same pattern, cover and light as the
  sky's layer, with a sunlit top seen from above), which a camera can fly
  through and look down on; `cloudMode` reads it back. The default
  `'dome'` is unchanged and adds nothing to the scene.
- **The AR sun check**:
  - **`ar/sun-check-geometry`** (deep import): the sun's direction, the
    sighting error, `alignmentYawDeg`.
  - **`ar/sun-marker`** (deep import): the virtual sun and the reticle.
  - **`ar/sun-check`** (deep import): `startSunCheck`, the controller the
    RecorderApp's debug wheel switches on.
  - **`ar/session-disposers`** (deep import): `registerSessionDisposer`, so
    an app can tie its own UI to the AR session's end.
- **QR capture cadence constants**: `QR_CAPTURE_INTERVAL_CONSTRAINTS`
  (`{ min: 50, max: 1000, step: 25 }` ms) and `DEFAULT_QR_CAPTURE_INTERVAL_MS`
  (125), on the `ar/qr` barrel and
  **`ar/qr/qr-capture-cadence`** (deep import). The one definition of the QR
  capture interval's default and bounds; the Recorder's settings and the QR
  demo's `?interval=` read them instead of restating them.
- **QR capture-pipeline hooks**; the options
  below are optional (the `offerFrame` signature change and the new required
  `isBusy()` member are under Breaking changes above):
  - `startCameraFrameCapture({ onCaptureTiming })` reports per-capture
    `CaptureTiming` (`blitReadbackMs`, `flipCopyMs`, size); without it the
    capture path never reads the clock. `CaptureTiming` is exported from `/ar`.
  - `startCameraFrameCapture({ wantsFrame })` and `CameraFrameSource.setWantsFrame`:
    the consumer vetoes captures it would drop (e.g. while its detector is
    busy), skipping the GPU readback without consuming the interval.
  - `CapturedCameraFrame`, `poseFromArPose(arPose)` and
    `capturedCameraFrame(image, arPose, xrTimeMs, timeOriginMs)` (`null`
    without a pose), exported from `/ar` and
    **`ar/captured-camera-frame`** (deep import).
  - `CameraFrameSource<TFrame = RgbaImage>` is generic over what its
    `capture` builds, and `capture` now receives the XR frame `timestamp`.
    Existing `CameraFrameSource` code compiles unchanged (the default is
    `RgbaImage` and a zero-argument `capture` still type-checks).

- **`test-utils/zip-central-directory` resolves for the first time.** The
  `./test-utils/*` export only serves what the build emits, so this
  subpath was advertised but broken - importing it failed. It is now
  built, which also makes `readStoredEntryBytes(bytes, name)` available
  alongside `readStoredCentralDirectory(bytes)`: it returns one stored
  entry's bytes by name, or `undefined` when the archive has no such
  entry, and throws on a deflated entry rather than handing back
  compressed bytes. Test-only; it reads an archive back with a parser
  independent of the library that wrote it.

### Changed

- `ar/sun-check` uses the shared percentile and median helpers; its
  results are unchanged.

- **`OpfsOsmBlobStore` reports failures through an injected `warn` and no
  longer imports the framework logger** (`osm-bridge`). The constructor
  takes an optional `warn(message, details)`; the new type
  `OsmBlobStoreWarn` describes it. Without it, a failed write or listing
  goes to `console.warn` with an `[OsmBlobStore]` prefix, where it used to
  go to the logger (log buffer and a Sentry Issue). Pass
  `warn: (m, d) => log.warn(m, d)` to keep the old behaviour, as OsmDemo's
  worker does. Why: the module now loads in no-build pages (its graph no
  longer reaches `@sentry/browser`), which lets the design system's globe
  lab warm OsmDemo's tile cache during its fly-in.
- **The slider guard holds a cancelled swipe until the finger lifts.** It
  used to stop at `pointercancel` (the browser taking the swipe over for
  scrolling). Blink's source can keep writing the value on later
  `touchmove`s after its own first-move direction lock, so the guard now
  keeps the slider frozen until the touch sequence's `touchend` or
  `touchcancel`, and re-arms for any new finger meanwhile. A defence from
  the source: headless Chromium did not reproduce such late writes.
- **The guard's direction threshold is 12 px, up from 10** (owner decision
  2026-09-30): a swipe leaning 40 degrees off vertical that starts with a
  sideways twitch now stays a scroll.
- **`guardSliderAgainstScroll(input)` is deprecated** in favour of
  `guardSlidersIn(input)`.
  - **Migration:** replace per-slider calls with one
    `guardSlidersIn(document)` in the page's entry; keeping a per-slider
    call under a page-wide install double-guards that slider.
- **The compass cold start is on by default wherever GPS fixes are fed**.
  `createGpsPositionHandler` now starts the `AbsoluteOrientationSensor`
  watch at the first fix that arrives while recording, so later fixes carry
  `rawAbsoluteOrientation` and the core's cold-start yaw override (default
  on since 2026-07-25) can act. Before, only apps that started the watch
  themselves (the Recorder, OsmDemo) got it; the Tour Viewer,
  MinimalExample and AnchorStarter now do too, with no code change.
  - **No new permission prompt:** off Chrome Android (iOS, Safari, Firefox,
    desktop, headless) it reports `unavailable` before any permission
    query; it never calls `DeviceOrientationEvent.requestPermission`. An app
    that already started the watch is never restarted (new
    `ensureAbsoluteOrientationWatch`).
  - **Opt out** with `absoluteOrientation: 'off'`; observe the default's
    status with `onAbsoluteOrientationStatus`. Any other value throws a
    `TypeError` at creation.
  - **Cost:** one 20 Hz sensor while it runs; the handler never stops it
    (the app's own `stopAbsoluteOrientationWatch()` still does).

- **QR votes carry their provenance**. Every payload `buildQrGpsVotes` builds is
  stamped `rawGpsPoint.source: GPS_POINT_SOURCE_SYNTHETIC_QR`, the core's
  provenance field (`gps-plus-slam-js` 1.25.0), which the reducer keeps on the
  stored point. Recordings written from now on can tell a vote from a device fix
  (`gpsPointSourceOf`); older recordings read as device, as before. The core
  does not weigh or trim by the stamp. `core` re-exports `gpsPointSourceOf`,
  `GPS_POINT_SOURCE_DEVICE` and `GPS_POINT_SOURCE_SYNTHETIC_QR`. The module and
  its page no longer call the votes "very-high-weight": a vote weighs about one
  GPS fix (`1/max(acc, 1 m)^0.1`).

- **The cloud slab reads its thickness at step boundaries and lights each step
  exactly**. The layered "slices" seen from above at low step counts came from
  one thickness read and one light sample per step. The march now reads the
  thickness at N + 2 jittered nodes, finds the part of each segment under the
  interpolated top (a secant step), and integrates the sun's light over it in
  closed form. Steps are spaced uniformly from above and quadratically from
  below and inside. At steep views from above, 8 steps now carry 4-23x less
  layer bias than before; from below and inside, 16 steps stay within 15 % (plus
  a small floor) of their previous error. The default step count is now 8 (was
  16): the look-dev page showed no difference worth the cost.
- **`solveQrPoseMultiView` drops unusable views instead of failing**: a view
  with a mirrored or non-finite quad, bad intrinsics, a non-unit camera
  quaternion or no single-frame solve is left out and counted in the new
  `droppedViews`; `null` only when no usable view is left. The result also gains
  `viewRmsPx`, each used view's own corner error.
- **QR corners now come out in SYMBOL order (TL, TR, BR, BL of the printed
  code)**.
  `BarcodeDetectorFrontEnd` reorders the native detector's corners from the
  image's finder patterns (`ar/qr/qr-corner-order`); the native detector on
  Android reported IMAGE order, which turned every solved pose by 90 or 180
  deg whenever the code was seen sideways or upside down. When the image
  cannot tell, the code's chained order (see "The corner order is chained
  frame to frame") or the detector's order is kept. A third, optional constructor argument
  (`orderCorners`, type `CornerOrderer`) replaces the rule.
  Recordings made before this change keep their native-order corners, and
  replay re-solves them unchanged. A cross-scan through each candidate
  finder's core (as zxing does) keeps the alignment pattern near BR from
  passing for a finder on some codes (milestone review 2026-09-24).
- **`BarcodeDetectorFrontEnd`'s default conversion no longer copies the
  frame** when it can be adopted (plain-`ArrayBuffer`-backed pixels), saving
  one full-frame copy per decode.

- **`downloadZip` resolves a boolean**: `true` when a download or save was
  started, `false` when the user dismissed the save picker (nothing was
  written; that path used to resolve silently). Callers awaiting `void`
  are unaffected.
- **`OpenedArchive.evict()` no longer waits for an in-flight warm
  download - it aborts it.** The session keeps streaming remotely, a
  recovery download is still awaited (it serves a live read), and the
  evicted latch still guarantees nothing repersists after the call. Before,
  a caller clearing the cache while a tens-of-MB warm was running waited
  for the whole download (the Tour Viewer's "Clear cache" sat at
  "Clearing…" for minutes on a phone). Callers that did
  `dispose(); await warmed; await evict()` can drop the middle step.
- **`BoundedLocalCacheStore.clear()` resolves the number of index entries
  it removed** (was `void`; awaiting callers are unaffected), and a new
  **`size()`** reports the index length - read it BEFORE evicting an open
  session's copy when the number feeds a "cleared N" message, because
  `delete`/`evict` drop that entry from the index first.
- **Opening a remote archive on `@zip.js/zip.js` 2.9 or newer costs one
  read of up to 64 KB** (the library now fetches its whole
  end-of-central-directory search window at once instead of a 22-byte
  probe; measured 2026-09-07 against 2.11.2). Entry reads are unchanged
  (three range requests per entry). The framework's peer range (`>=2.7.0`)
  is unchanged; the request-budget test now sizes its archive so this
  fixed cost is the small fraction it is on a real recording. One more
  consequence for CONSUMERS' TESTS: zip.js 2.9+ reads a `BlobReader`'s
  source through `blob.stream()`, which jsdom's `Blob` lacks — a jsdom test
  that pushes a Blob through the zip export needs a `Blob.prototype.stream`
  polyfill in its setup (the recorder's `src/test-setup.ts` is one).
- **`WayfindingHud` gained a REQUIRED member, `entranceStats()`.** Code
  that builds a `WayfindingHud`-typed object by hand — test doubles, mostly
  — must add `entranceStats: () => ({ redraws: 0, drawMs: 0, animating: 0,
entranceMs: 0, peakDrawMs: 0 })` to compile; a consumer that only calls
  the handle is unaffected.

### Added

- **`rgbaImageToJpegBlob(frame, quality)`** on `/ar` (and
  **`ar/camera-blit-capture`** (deep import)): the RGBA (top-left origin)
  → JPEG encoder `CameraBlitCapture` always used, exported so an app can
  encode a camera frame it already holds (the Tour Viewer's placed
  photos) without a second copy of the canvas dance; OffscreenCanvas where
  available. A data length that is not `width * height * 4` rejects.
- **Store-mode zip writing from in-memory entries, and rebuilding an
  existing zip** (`/storage`; the modules are **`storage/pack-files-as-zip`** (deep import), **`storage/zip-rebuild`** (deep import) and **`storage/zip-entry-path`** (deep import)):
  **`packFilesAsZip(entries)`** writes `{ path, data: Blob | Uint8Array |
string }` entries uncompressed so a range reader can slice them out
  (an empty list is a valid empty archive); **`rebuildZipWithEntries(zip,
entries, { onProgress? })`** re-emits an existing archive with entries
  added or replaced by path, keeping every other entry byte-identical, and
  THROWS (`ZipPackagingError`) rather than returning the input on failure;
  **`assertSafeZipEntryPaths(paths)`** is the one path rule set every
  writer applies (empty, absolute, drive-lettered, backslash, `.`, `..`,
  empty segment, trailing slash, duplicate). Absorbed from community PR
  #321 and hardened per its review; `exportSessionHandleAsZip`'s composed
  contributor paths (`subdir/relativePath`) now go through the same
  validator (a trailing slash, an empty segment, a drive-lettered or
  backslashed subdir is rejected where it was silently accepted), and
  `embedCoverageInSessionJson` is a wrapper over the rebuild. The rebuild
  re-emits an opened archive's existing entries AS THEY ARE (a duplicate
  name collapses to its last occurrence) and reads them as Blobs, so a
  phone-sized recorder zip is not copied onto the JS heap; only the new
  entries are validated. Also on `/storage`: `writeStoreZip(entries,
caller)` (the writer without validation, for callers that validated)
  and `assertWritableZipEntries(entries, caller)`.
- **`tour.json` - the tour manifest** (`/ar`; **`ar/tour-manifest`** (deep import) and **`ar/tour-archive`** (deep import)): `parseTourManifest`,
  `serializeTourManifest`, `createEmptyTourManifest`; objects are text
  `pin`s and captured `photo`s, each with an exact geo pose (lat, lon,
  absolute altitude, rotation against north) minted like a printed code's;
  `TOUR_MANIFEST_ENTRY`, `TOUR_CONTENT_FOLDER`, `TOUR_MANIFEST_VERSION`,
  `tourContentEntryName(id, ext)` (`content/<id>.<ext>`; a photo's
  `image` must be that name for its own id), `tourManifestEntryOf`,
  `readTourManifestFromEntries(names, readText, parse)` (null for no
  manifest; a broken manifest REJECTS), `TourManifestValidationError`;
  `TourObject` is the union `TourPin | TourPhoto`. The geo-pose validator
  (`HEADING_CONSISTENCY_TOLERANCE_DEG` now public) moved from
  `qr-level.ts` into **`ar/qr/geo-pose`** (deep import) - `parseGeoPose(value, { path,
fail })` - so the level and the manifest share one rule set;
  level messages are unchanged.
- **`circleEntrance` on `createWayfindingHud`** (opt-in): the circle indicator is the design system's diamond building itself up — the outline drawn over 800 ms, the accent dot popping at 600–850 ms, the sheet's `--ease-out` — each time a target appears or comes back through the distance gate (a head turn does not restart it). Drawn per target into a canvas texture with a 30 Hz redraw cap and a 60 ms stagger for simultaneous spawns; reduced motion (the OS setting, or `reducedMotion: true`) shows the finished marker at once. Mutually exclusive with `circleSprite`; meant alongside `arrowSprite`. `WayfindingHud.entranceStats()` reports the last frame's redraws, their wall-clock cost, how many entrances still animate, and the costliest entrance's accumulated and peak draw milliseconds — the on-device cost readout (the accumulated figure clears the browser clock's 100 µs floor where a single frame does not). The building blocks are public on `/visualization` (`computeDiamondEntrance`, `DIAMOND_ENTRANCE`, `createDiamondMarkerTexture`, `DIAMOND_GEOMETRY`) and **`utils/cubic-bezier-easing`** (deep import) — evaluates CSS `cubic-bezier()` timing functions exactly.

## [1.24.0] — 2026-09-05

Requires `gps-plus-slam-js` ≥ 1.24.0.

### ⚠️ Breaking changes

- **The solver's option family is named `consensusSolver*` everywhere**,
  aligned with `gps-plus-slam-js` 1.24.0: `createSlamAppStore({
enableConsensusSolverComparison })`, the re-exported actions
  `setConsensusSolverComparisonEnabled` and
  `setConsensusSolverHeadingPenalty`, the `gpsData` state field
  `consensusSolverComparisonEnabled`, and the `AlignmentOverrides` key
  `consensusSolverEnabled`. The previous names are gone rather than aliased;
  TypeScript consumers get a compile error, a JavaScript consumer passing the
  old override key gets `setAlignmentOverrides`' thrown `unknown key`.
  **Recordings are not migrated:** the two store actions are persisted by
  type string, so a recording made before this release with the comparison
  arm or the heading penalty set replays those actions as ignored and runs
  the default solver configuration.

- **Removed from `/ar/qr`** (`createQrDetectionScheduler`,
  `QrDetectionScheduler`, `QrDetectionSchedulerConfig`): the QR-specialised
  aliases over `createDetectionScheduler<T>`. Nothing but their own tests used
  them; instantiate the generic with `TResult = QrPoseSolution`.
- **Removed from `GpsAnchorOptions`** (`floorY`, `angleThresholdInDegrees`,
  `heightAboveGround`): accepted since the port, never read by the anchor.
  Drop them from your options object; behaviour is unchanged because they
  never had any.
- **`state/app-selectors`** (`selectAlignmentMatrix`, `selectGpsPositions`,
  `selectOdometryPositions`, `selectOdometryRotations`, `selectZeroReference`)
  are plain functions rather than `createSelector` outputs. Returned values
  and reference stability are unchanged; the reselect surface (`.resultFunc`,
  `.recomputations()`, `.clearCache()`, extra selector arguments) is gone.

### Changed

- **The wayfinding HUD's procedural cone and ring wear the design system's
  accent** (`#f2971f`) instead of the prototype's red `0xff3b30`, and the ring
  is a third as wide (0.0133 at `indicatorScale` 1, outer radius unchanged at
  0.12). Pass `indicatorColor` to keep another tint.
- **URL-loaded `arrowSprite` / `circleSprite` textures are tagged
  `SRGBColorSpace`.** They were sampled as linear and rendered lighter than
  the image file; a caller-passed `THREE.Texture` keeps its own colour space.
- **`lerpAngleDeg`** now returns `+180` where it returned `−180` for two
  angles exactly 180° apart, because it is built on the shared
  `bearingDeltaDeg` (`utils/bearing-degrees`). Both are shortest arcs; only the
  turning direction at that single boundary changes.

### Added

- **`createWayfindingHud({ indicatorColor })`** — tint of the procedural
  indicators (`THREE.ColorRepresentation`; the shape is validated and `null`
  rejected, a string's content is passed to `THREE.Color` unchecked), also
  exposed as `DEFAULT_WAYFINDING_HUD.indicatorColor`. Inert in image mode.
- **`utils/bearing-degrees`** gains `bearingDeltaDeg(a, b)` — the signed
  shortest difference in `(−180, 180]`, replacing two unnamed copies.
- **`utils/median`** (deep import) — now a built entry.
- **`visualization/wayfinding-targets`** (deep import) — `createTargetResolver`,
  the wayfinding HUD's boundary validation as a pure, directly tested module;
  `WayfindingTarget` is re-exported unchanged by `wayfinding-hud`.

- **`utils/compass-influence-mapping`** (deep import) — the "influence 0..1 →
  seven compass settings" contract, moved out of the OSM demo so any app with
  a compass-influence slider shares one definition of "influence 0 is GPS
  only" (three settings, not one). `experiments` is a required parameter and
  no defaults are exported: the demo's `ramp` gate and 15° tolerance stay the
  demo's decisions.
- **State re-exports for core 1.23.0**: `setAlignmentOverrides`,
  `setCompassPairSelectionMode`, `setCompassPairSelectionRequireTrust`,
  `setConsensusSolverHeadingPenalty`, the consts `ALIGNMENT_OVERRIDE_KEYS`,
  `COMPASS_TRUST_GATE_MODES`, `COMPASS_PAIR_SELECTION_MODES`, and the types
  `AlignmentOverrides`, `CompassPairSelectionMode`. Derive dropdown lists from
  the consts rather than mirroring the unions — the fourth trust-gate mode,
  `latch`, is the reason.

## [1.22.0] — 2026-09-01

Requires `gps-plus-slam-js` ≥ 1.22.0.

> ⚠️ **This MINOR carries breaking type changes.** It is numbered 1.22.0 rather
> than 2.0.0 to keep one version number across both packages —
> `gps-plus-slam-js@1.22.0` made the same call for the same change (owner
> decision, 2026-09-01). The cost is stated plainly: a consumer on `^1.x` gets
> these changes with no version-level warning. **Pin `1.20.0`** if you need the
> old types. There is no 1.21.0; the framework goes 1.20.0 → 1.22.0 so the two
> packages carry the same number.

### ⚠️ Breaking changes

- **Device orientation can now say "nothing was reported"** —
  `DeviceOrientation.alpha` / `.beta` / `.gamma` are `number | null`, and
  `PoseReceivedPayload.sensorOrientation` is `DeviceOrientation | null`.
  Consumers that read these angles must handle `null`.
  - **Why:** `snapshotDeviceOrientation` used to substitute `0` for every
    absent axis, and `0` is a legal reading meaning "facing north, flat and
    level" — so nothing downstream could tell "no compass" from "pointing
    north". The value is not diagnostic: it reaches
    `calcRotationOffsetFromRestart` in the core library, the rotation
    correction applied to the world after a tracking restart.
  - **What was actually damaged:** two fabricated readings cancel each other in
    `newSensor · inv(lastSensor)`, so a device with no magnetometer was never
    harmed. The MIXED case was — compass availability changing between the last
    valid pose and the restart, so one snapshot carried a real heading and the
    other a fabricated zero, and a whole absolute heading was applied as though
    the device had turned by it.
  - The tracking slice's restart payload now **omits** an absent orientation
    instead of zeroing it, so the core's `resolveSensorPair` can refuse a
    half-real pair rather than trusting it. The `?? sensorOrientation`
    back-fill — which copied the new reading into the old slot — is gone: its
    effect was benign (equal sides cancel) but it wrote a fiction into the
    recording to get there.
  - Per-axis nulls are preserved rather than collapsed to a single null: a
    phone with no magnetometer reports a null `alpha` beside real
    `beta`/`gamma`, and the library pairs the axes individually so tilt still
    corrects while heading cancels.
- **`replayRecording`'s first parameter widened** from `Uint8Array` to
  `ZipSource`, and it takes an optional `ReplayRecordingOptions` second
  argument (abort seam included). Passing a `Uint8Array` still works.
- **`QrRawDetection` is no longer a named export.** It appears in an exported
  callback signature, so consumers still reach it by inference; only the
  `import type { QrRawDetection }` form breaks.

### Features

- **QR anchor authoring and tracking pipeline** — a printed code can now be
  minted into a geo-anchor from a whole recording, and recognized at runtime.
  All deep-importable under `ar/qr/*` and `utils/qr-payload/*`:
  - `qr-code-id` / `qr-code-origin` — code identity and the "is this ours"
    safety gate, plus the `qr/<id>.json` level convention.
  - `qr-level` / `qr-level-archive` — level parsing and archive lookup, with
    widened mint quality.
  - `qr-sighting-accumulator` — folds per-frame detections into sightings.
  - `qr-anchor-mint` / `qr-mint-level` — assemble a mint level from a recording.
  - `qr-vote-budget` — bounds how much a single session may vote.
  - `qr-launch-dispatch` / `qr-print-plan` — `?qr=` launch handling and print
    layout planning.
  - Every one of them is a **per-file dist entry**, deep-importable through the
    `./ar/*` and `./utils/*` wildcards, so an app can wire the pipeline without
    pulling the whole `/ar/qr` barrel into node unit tests.
- **Capture-time geo join and replay** —
  - `replayActions` is now exported from `state`: replay a pre-loaded action
    list without going through a zip.
  - `state/segmenting-actions` names the actions that segment a recording
    (`SEGMENTING_ACTION_TYPES`, `isSegmentingActionType`).
- **Google Drive tours through the CORS proxy** — share-link normalization,
  range-probe and remote byte-source hardening, with `410 Gone` no longer
  conflated with the two other conditions it had been folded into.
- **Shared helpers unified** — `utils/median` (the weighted-median
  family) and the new `utils/bearing-degrees` replace copies that had drifted
  apart; see the fixes below for what the drift had cost.

### Bug Fixes

- **`weightedMedian` did not honour the tie convention it documented.** On an
  exact half-weight tie the lower of the two straddling values should win;
  `total` sums every weight while `cumulative` sums a prefix, so the two
  accumulate rounding differently and an exact tie could miss by a ULP. Found
  by property tests on their first run.
- **`recencyHalfLifeS` was divided by unguarded.** It is caller-supplied public
  API. Zero gives the newest sighting `1/(1 + 0/0)` = `NaN` and every older one
  `0`; a negative value can give `Infinity` or a negative weight.
  `weightedMedian` drops all of those and falls back to the _unweighted_
  median — so the weighting silently did not run.
- **`computeCaptureSize` handed `NaN` straight to render-target allocation.**
  `cameraWidth <= 0` is false for `NaN`, so `NaN` flowed through `Math.floor`
  and survived `Math.max(1, NaN)`; `(Infinity, 1080, 1)` produced an infinite
  edge. Both reached `new THREE.WebGLRenderTarget(...)`.
- **A disposal raced its own flag.** The deadline race's loser was disposed
  using a flag set inside the `catch`, at least two microtasks after the gate
  rejects, while the disposal handler is registered first — so an open settling
  inside that window was disposed by neither path. That is the leak the block
  was added to close.
- **Two runtime validator lists only _looked_ type-checked.** TypeScript accepts
  an incomplete array literal for `readonly T[]`, so a list missing a union
  member compiles cleanly — and both lists were runtime validators, meaning a
  legitimate value was rejected in production. `BLUR_METRIC_IDS` is now the
  source of truth and `BlurMetricId` is derived from it.
- **Six unnamed bearing normalizers**, `((deg % 360) + 360) % 360` written out
  in six files, one of which had received a fix the others never did. Now one
  named `utils/bearing-degrees`.
- Plus the accumulated fixes from PR reviews #369–#391 across the AR, storage,
  replay and visualization modules.

## [1.20.0] — 2026-08-26

Requires `gps-plus-slam-js` ≥ 1.20 (the `resetGpsSessionData` carrier).

### Features

- **Range-based zip streaming transport** (`storage` subpath) — open a
  cloud-hosted archive without downloading it whole: `openRemoteArchive` runs
  share-link normalization (Dropbox/GitHub/Google Drive/OneDrive →
  raw-download URLs) → a revalidated cache lookup (ETag / Last-Modified /
  size) → an HTTP range probe with a pure fallback policy (206 ranges, 200
  eager-local, full-download degrade, typed rejections) → the right
  `ByteSource`, plus a background warm-download that switches a live session
  onto a local copy exactly once and persists it via the Cache API only when
  the switch took (size-mismatch poison guard). Includes
  `BoundedLocalCacheStore` (LRU cap + `clear()`), `ByteSourceReader` (zip.js
  adapter with EOF clamping), a per-read instrumentation seam (`onRead`), and
  `StructuralReadError`'s permanent-vs-transient failure split. Originates
  from community PR #322 (thanks @superhellth), hardened with strict 206 +
  body-length validation, safe-integer size parsing, UTF-8 share-link
  tokens, and a measured request-budget test. The `utils/qr-payload`
  launch-URL codec (`buildQrLaunchUrl`, `decodeDictionaryPayload`) is now
  deep-importable for `?qr=` launch handlers.
- **`teardownArSessionState` (`state/ar-session-teardown`)** — the shared
  AR session-end STATE teardown (close the recording, drop the session's
  odometry↔GPS pairs via the core's `resetGpsSessionData` while keeping
  the zero, clear the coordinator cache). Unified from three identical
  app sequences; requires gps-plus-slam-js ≥ 1.20.
- **`decodeFrameTexture` promoted from the recorder** —
  `visualization/frame-texture-decoder` decodes an image Blob into an
  UPRIGHT `THREE.Texture` (the ImageBitmap orientation contract: browsers
  ignore three's `flipY` for bitmap uploads, so the decoder pre-flips),
  with an optional downscale divisor. Shared so consumer apps don't copy
  the orientation contract.
- **QR-pose authoring surface deep-importable** — `ar/qr/qr-level`,
  `ar/qr/qr-gps-vote` and `ar/qr/qr-tracking-controller` are now per-file
  dist entries (alongside `ar/qr/qr-geo-pose-minting`), so a consumer app
  can wire the QR tracking pipeline without pulling the whole `/ar/qr`
  barrel into node unit tests.

> **The ten entries below were RECONSTRUCTED on 2026-09-11**, from the
> commits between each version's bump, and they read differently from the
> entries around them on purpose. The ones written at release time say what
> a release was FOR; these say what changed, because that is all the record
> still holds. Where a release's externally visible surface is genuinely
> unclear from its commits, the entry says so rather than inventing a
> summary.
>
> **Which versions exist here is not a judgement call**: the list comes from
> the registry, so every version below was really published and every
> version absent from this file was never published. That closes the gap
> between 1.3.0 and 1.20.0 - ten releases, roughly two months, documented
> for the first time.

## [1.19.0] — 2026-08-24

The largest of the backfilled releases: 82 framework commits over nine
weeks, and the one where several helpers stopped existing three times over.

### Features

- **Production elevation-offset estimator** — a slew-limited median with a
  freeze layer, alongside a corpus-validated floor estimator with a plane
  fit and a confidence model.
- **A log-only diagnostics action**, so a measurement survives the session
  that took it.

### Changed

- **One implementation each for helpers that had several.** `escapeHtml`
  became the workspace's single escaper; `clamp01` became one per package
  and `smoothstep` one in the OSM demo; the distance formatter became one
  formatter with three call-site rules. A consumer that imported any of
  these from a second location will have to move to the surviving one.
- **The toast mechanism moved out of the OSM demo** and into the framework.
- **The occlusion mesh takes one `mode` field**, replacing a boolean and a
  mode that could disagree.

## [1.14.0] — 2026-07-19

### Features

- **`compassVoteWeight` store option** — the carrier for a vote-weight
  control. Dispatched once `gpsData` exists; absent means the library
  default, so existing consumers are unaffected.
- **`enableCompassExperiment` and an estimator-comparison store opt-in.**

## [1.13.0] — 2026-07-18

### Features

- **`startHitTestReticle`** — a shared hit-test reticle driver, so an app
  placing content on surfaces no longer writes its own.
- **The wayfinding HUD** — `createWayfindingHud` plus the placement seam
  ported from the HUD prototype, with an explicit-tick mode for callers
  that drive their own frame loop, and frame-rate-independent damping of
  the circle.
- **The Stats.js performance overlay** was promoted into the framework.

### Performance

- **The occluder re-mesh worker gained a fast path** (about 69 % off the
  smooth re-mesh), and the carve walk was fused into the occupancy grid
  (fold time down about 31 %).

## [1.11.0] — 2026-07-12

**This release removes exports.** It is the one version in the backfilled
range where an upgrade can fail to compile, and the commits are marked
breaking in the history.

### Removed / Changed

- **The webxr-session callback injectors folded into `initAR` options**,
  and the session injection exports were deleted - replay owns its scene.
- **The recorder settings catalog moved into the recorder app**, out of the
  framework.
- **The dead legacy single-tile `MapOverlay` was deleted**, along with
  zero-consumer `webxr-session` exports.
- **The QR cluster split into `ar/qr/`**, the first step of the `ar/`
  restructure - import paths for QR modules changed.

### Features

- **`flushPendingWrites`** — a drain hook the stop flow awaits before
  actions and readers run, so a recording's writes are on disk before
  anything reads them.
- **An FFT high-frequency-energy metric** for image quality, with a
  blur-metric selector.

## [1.10.0] — 2026-07-11

### Features

- **A built-in object-pose bootstrap source for `createGpsAnchor`.**
- **`initAR` applies the Chromium tab-crash workaround by default.**

### Changed

- Internal tightening from a quality review: depth acquisition became lazy
  behind the sample-interval gate, the live-map snapshot rebuild is
  memoized on input references, `app-selectors` is typed against the
  `gpsData` slice only, and zip export consumes the OPFS layout owner's
  sessions handle.

## [1.9.1] — 2026-07-10

A packaging-only release: pnpm 11 configuration, `engines.node >= 22.14.0`,
and a 24-hour minimum release age. No source changes.

## [1.9.0] — 2026-07-09

### Features

- **QR launch-URL payload codecs** — candidates A2-A5 with total decoders,
  then pruned to the measured-best, with `buildQrLaunchUrl` as the helper a
  consumer calls.
- **`loopClosureDebug` recording option**, and a core re-export of
  `createLoopClosureHandler`.
- **`ZipSource` supports lazy loading** through a Reader integration.
- **The live map follows the fused pose**, not the raw GPS fix, and
  auto-centres on the blue dot.

## [1.8.0] — 2026-07-04

### Features

- **A session-end hook plus full teardown** when the system ends an
  `XRSession` - the case an app cannot observe on its own.
- **The AR far plane rises to 200 m**, via exported `AR_CAMERA_*` frustum
  constants a consumer can read rather than guess.

### Fixed

- The CSS3D minimap plane was re-fitted so it clears the viewer plane at
  map-viewing pitches for every yaw.
- Packed-cell keys were consolidated into one implementation, and every
  key-touching path guarded against aliasing outside the ±65535 envelope.
- `createSlamAppStore` now rejects `extraReducers` keys that collide with
  framework-reserved slices, rather than letting one silently win.

## [1.7.0] — 2026-06-28

### Features

- **The Phase-4 Stage-0 cold-start compass override is on by default.**

### Removed

- **The inert `computeCompassAgreement` and its first-agreement subsystem.**
- **The dead legacy `rawDeviceOrientation` / `compassAbsolute` fields** are
  no longer written on GPS events.

### Fixed

- A corrupt alignment matrix scores as a failure rather than as perfectly
  stable, and a non-finite `matrixDelta` can no longer make the score NaN.

## [1.4.0] — 2026-06-21

### Changed

- **Scenario layout became recorder-owned.** Scenario logic was deleted from
  framework storage and the scenario-aware zip export moved to the recorder,
  leaving a generic primitive behind. A consumer relying on the framework's
  scenario handling has to move to the recorder's.
- **`SessionMetadata.scenarioName` was renamed to `contextTag`**, with a
  replay fallback so existing recordings still load.

### Features

- **A frame-tile display-resolution slider** in settings, and a setup order
  that asks for permissions first and GPS last.

### Fixed

- Several error paths were isolated so one throwing step cannot strand a
  session or corrupt a lock state machine, and the QR-derived-pose fold
  cursor advances only past observations that were actually folded.

## [1.3.0] — 2026-06-13

### Features

- **Captured-image pixel dimensions for aspect-correct frame tiles** — the image-capture pipeline now surfaces each captured frame's encoded pixel size. `CameraBlitCapture` exposes `getWidth()`/`getHeight()` (the render-target size, which equals the encoded JPEG size); the `captureFrame` callback returns a `CapturedFrame` (`{ blob, width, height }`) instead of a bare `Blob`; `ImageCaptureManager` attaches `width`/`height` to `CapturedImage` (blit render-target size, or canvas backing-store size on the `toBlob` fallback) when positive; and `selectFrameTilesInWebXR` projects the new `width`/`height` fields (exhaustiveness guard extended). These flow into `ArImageCapture.width`/`height` so consumers (e.g. the recorder's 3D frame-tile visualizer) can render frames at their true aspect ratio. Requires `gps-plus-slam-js` ≥ 1.3.0 (the schema carrier). Old recordings and captures without dimensions are unaffected (consumers fall back to square).

## [1.2.0] — 2026-06-13

### Features

- **Depth → occupancy-grid mapping** — ported the Unity occupancy-grid core (`bresenham3d` ray-carving + `OccupancyGrid`) into the framework, added a `depth-unprojection` helper (screen + depth → raw WebXR point), captured each `XRView` `projectionMatrix` in depth samples (with a denser default grid), stored `latestDepthSample`, and wired the occupancy grid into the recorder store. `DepthCaptureOptions` now plumb depth recording options through the sampler without dropping `projectionMatrix`.
- **RGB voxel coloring (occupancy-grid port Iter 8)** — `DepthPoint` gains an optional, additive `rgb: [r, g, b]` (0–255) sampled from the camera frame in the same XR frame as the depth read; `DepthSampler` gains a `rgb` config (default true) + lazy `acquireRgbLookup` callback (at most one small GPU blit+readback per emitted sample via the new `CameraBlitCapture.captureToPixels()` and the pure `ar/depth-rgb-lookup`); `OccupancyGrid.getCellColor()` exposes a per-cell running average of the colored observations; `DepthCaptureOptions.rgb` recording option (default on). Old recordings and rgb-off sessions are unaffected (consumers fall back to height-based coloring).

### Bug Fixes

- Cap `bresenham3d` trace span to prevent a main-thread freeze on long rays
- Reject non-negative-integer `stopDistance` in `bresenham3d`
- Clarify `OccupancyGrid.addSample` behavior and ensure point-order independence in carving
- Correct `WEBXR_TO_NUE` imports to the correct subpath and add the missing entry file
- Close recorder payload field-drop seams (audit F2/F3/F4)

### Refactoring

- Make `DepthSample.points` readonly to enforce the no-mutation invariant
- Hoist the projection inverse + camera quaternion to a sample-scoped `DepthUnprojector`
- Pass `projectionMatrix` straight to `mat4.invert` in depth-unprojection

## [1.1.0] — 2026-06-08

### Features

- **ArWorldGroupAlignment** — `enableArWorldGroupAlignment()` applies lerped GPS→AR alignment on `arWorldGroup`, replacing per-anchor lerps with a single group-level correction
- **AR re-entry** — `enable()` now exposes `disable()` teardown with a `stopping` state, allowing clean AR session restart without stale state
- **`onBootstrapComplete` callback** — `createGpsAnchor` accepts an optional callback fired once the anchor's world-pose bootstraps
- **Hit-test reticle** — promoted from consumer apps into the framework as a first-class visualization primitive
- **Headless Enable GPS AR seam** — `enable-gps-ar` module provides a headless entry point for starting AR+GPS without UI
- **`registerXrFrameUpdate`** — new seam for per-frame XR callbacks + `requestHitTest` opt-in
- **Capability checker** — promoted to `ar/` with `contextLabel` for richer diagnostics
- **Onboarding-guidance coaching** — coaching seam over tracking-quality for consumer UIs
- **GPS-anchor guard** — `createGpsAnchor` now validates that the target `Object3D` is a descendant of `arWorldGroup`
- **Smooth steady-state corrections** — GPS-anchor corrections default to smooth interpolation
- **Chromium camera-access workaround** — version-gated `baseLayer` persistence for affected Chrome builds

### Bug Fixes

- Guard `refreshSupport` against clobbering active `starting`/`running` AR state with a stale probe
- Correct on-screen GPS-anchor hard-jump by removing the large-jump bypass
- Apply `WEBXR_TO_NUE` basis change to hit-test pose so the reticle stays centred
- Keep hit-test reticle pinned at screen centre under aligned `arWorldGroup`
- Start sensor watches only after `initAR` resolves in `enable-gps-ar`
- Isolate throwing listeners in `enable-gps-ar` `setState` dispatch
- Make orientation permission probe truly non-blocking in `enable()`
- Harden `updateRenderState` patch against `null` and explicit `undefined` baseLayer
- Isolate throwing per-frame callbacks so one bug cannot kill the render loop
- Isolate WebXR `baseLayer` persistence per `XRSession` via `WeakMap`
- Nest HUD overlays inside the `initAR` container
- Widen baseLayer patch window to all of Chrome 148 + add bootstrap diagnostics
- Publish `visualization` subpath artifacts in tsdown `entryFiles`

### Refactoring

- Tie `ArWorldGroupAlignment` disposal to the XR session lifecycle
- Remove D1 per-anchor lerp — steady-state corrections now snap instantly at the group level
- Derive recording action types from action creators in persistence middleware

### Documentation

- Update scene-graph docs: anchors ride lerped `arWorldGroup` alignment
- Cross-link trivial → starter → full example ladder
