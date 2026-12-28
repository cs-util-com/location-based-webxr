# ar-fakes.js

## Purpose

Fake device seams for the AR e2e specs: headless Chromium has no WebXR or
camera, so `installTourViewerArFakes(page)` installs
`window.__tourViewerSeams` (consulted by `src/seams.ts` in DEV only) via
`addInitScript` before any page script runs, plus the
`window.__tourViewerTest` control surface the specs read back.

## Public API

- `installTourViewerArFakes(page)` — call in `beforeEach`, before `goto`.
- `seedAlignment(page)` — dispatches the session zero and three consistent
  GPS fixes into the app store, so the mint gate and placement unlock.
  Shared by `ar-mode.spec.js`, `object-editing.spec.js` and
  `ar-layout.spec.js` (it was copied into the first two).
- `forceTrackingReady(page)` - dispatches the tracking-quality slice's own
  `reportUpdated` with `state: "ok"`, so the alignment is ready without a
  code: the walk's photos place and the visitor's stations are judged.
  Shared by `ar-mode.spec.js` and `sample-tour.spec.js` (moved out of the
  first when the second needed it, r881).
- `standAt(page, north, east, second)` - one device fix with the phone
  `north`/`east` metres from the fakes' zero, its AR pose taken back through
  the store's current alignment, so the camera stands exactly there. Shared
  by `stations.spec.js` and `sample-tour.spec.js`.
- `openFixtureTour(page)` - opens the fixture tour on the creator's page
  (`?nocache=1`, range streaming) and opens step 4; `enterArAndMeasure(page)`
  enters AR, arms the fixture code, seeds the alignment and measures it, so
  placement unlocks. Moved out of `object-editing.spec.js` when
  `summary.spec.js` needed the same
  steps.
- Control surface `window.__tourViewerTest`: `initARCalls` (records
  `hasCameraFrame` + the isolation flags), `captureCalls` (a plain copy of
  each capture config, a function recorded as `"function"`),
  `frameUpdates` + `frameElapsedS` (the fake `registerFrameUpdate` seam's
  registrations, cleared at each initAR as the framework clears them at
  each session end),
  `alignmentCalls`, `alignmentStore` (the real app store the alignment
  binding received — specs assert `recording.isRecording` through it),
  `stopCaptureCalls`, `endARSessionCalls`, `cameraFrameCallback`,
  `emitFrames(n)` (delivers fake frames - RGBA plus an identity capture pose
  and `capturedAtMs`, the framework's `CapturedCameraFrame` shape - through
  the initAR camera callback, each followed by one render frame a second
  later, so every emitted frame also runs the per-frame UI once; there is
  no `getCameraPose` seam to fake), `sessionEndCallback` + `endXrSession()` (simulate a system
  session end), `emitGps({ lat, lon, accuracy?, timestamp, arPosition })`
  (delivers one device fix through the GPS watch the session started -
  `gpsCallback`, kept by the fake `startGpsWatch` - paired with `arPose`,
  which the `getArPose` seam returns: the page's own path, coordinator,
  `recordDeviceFix` and the vote sink; the moved-code e2e, D20 M5c, needs
  it because the veto re-feeds the fixes the sink stored), and
  `armQrDetection(text, position?)` + `nextDetection` /
  `nextSolution` - scripted device-level QR results for the author
  pipeline; the REAL controller, slice, stability gate and mint run over
  them - plus `fakeScene` (a scene-root stub the image planes land in). Both stubs parent what they hold as three does (`parenting`), the world group under the scene, each shown and with an identity world matrix, so a visitor's tap on a world part finds the part shown under its station and a child's world pose reads as before. Since the stubs parent, in every spec that installs these fakes a station's content group has a parent chain up to the scene: its world parts tick, its model views count as shown, and a tap on a model or a part runs the pick before the pin sheet opens. The world group is parented (its `parent` is the scene) but deliberately not listed among the scene's `children`, so the scene's child counts the specs read are unchanged;
  `getArWorldGroup`/`getScene` return null until initAR ran, pinning the
  production ordering; `getStationAnchorParent` always returns null (the
  alignment fake creates no binding), so stations stand on the scene root
  as plain groups and the specs read them there; `locationPermission` / `locationOutcome` /
  `locationRequests` (the visitor screen's gate: what the permission
  query answers, what a location-only tap comes back with, how many taps
  were made); `geolocationPermissionRequests` (how often the controller
  asked for the location permission - none in the codes-only mode, QR-first
  `controllerLocationResult` (what that request answers; a phone
  indoors answers `granted: null`); `pdfViewer` + `pdfTabs` (the option `{ pdfViewer: true }`
  makes `openPdfTab` return a recording tab - the PDF's inline path, M0b -
  otherwise it returns null and the PDF is downloaded); `copied` (what
  `copyText` was given: step 6's Drive
  address); `downloads` + `saveOutcome` (the zips the setup offered
  for download - the fake `shareOrDownloadZip` captures the blob instead
  of saving, and reports `saveOutcome`, false meaning nothing left the
  page; the installer's `{ saveOutcome }` sets the first save's, since the
  Finish saves by itself before a spec can flip it). The ROUTE is chosen by
  the installer's `{ shareRoute }` option
  rather than through `__tourViewerTest`, and deliberately so: the app
  reads the share capability once while wiring its buttons, so a spec
  flipping it after load would get the share copy under a download label.
  `endARSession` fires `sessionEndCallback({ requestedByApp: true })`
  like the real XR session's end event does, so an app-requested end runs
  the app's teardown in the specs too (the finish step relies on it).
  `reticleVisible` / `reticlePosition` / `reticleDisposals` and
  `encodedFrames` script the creator's placement layer (the hit-test
  reticle and the JPEG encoder fakes; `createLabel` is deliberately NOT
  faked - Chromium has a canvas, so pin labels are the real text sprites,
  and a plain-object stand-in was refused by three's `Object3D.add` with
  only a console error); a tap in AR: `startHitTestReticle` keeps the app's select
  listener as `xrSelect`, `tapXr(selector?)` taps like the runtime does
  (with a null target ray, a screen-centre tap) -
  `beforexrselect` dispatched at the overlay element first, and NO select
  when it was cancelled (it returns whether the select fired) - and
  `pickObjectInView` returns the scripted `pickId` only when the app
  rendered that id (`pickTargets` records the ids it was offered; the stub
  scene has no geometry, the real raycast is `object-pick.test.ts`'s);
  `timers` + `fireTimers()` are the scan
  gate's escape clock (the `schedule` seam), so a spec fires it
  without waiting. The stations: `createWayfindingHud`
  keeps every start in `huds` (`{ getTargets, look, disposed }`) and
  counts `hudStarts`; the walk starts two (the focus's look
  first), kept as `hudPair`, and `hud` reads the
  pair as the one HUD a spec asserts on (`getTargets` the pair's targets
  together, the focus's first; `disposed` once both are); `createAudioElement` returns a fake element
  that records every source it is asked to play in `audioPlays` and counts
  `audioElements`; `loadGlbModel` is NOT faked (the real GLTF loader
  parses the fixture's minimal `.glb`). The troubleshooting recording's depth: `initARCalls` records `hasDepth`,
  `depthCaptureCalls` / `stopDepthCalls` count the depth seams (and, for
  the mesh cursor, `meshSurfaces` /
  `meshSurfaceDisposals` count the stand-in mesh surfaces and
  `reticleSurfacePick` says whether the ring was given a pick;
  `meshPointAt`, null until a spec sets it, gives the stand-in's answer for
  a screen point as `{ position, normal? }` in GPS-world NUE, so a drag can
  follow a surface), and
  `emitDepthSample()` feeds one sample through the initAR depth callback
  (`depthCallback`). The fake world group's `matrixWorld` and `worldToLocal`
  follow the store's alignment (the identity before one exists), as the real
  group's matrix does: the creator's placement reads the reticle's
  odometry through it, and the authoring settle maps that back through the alignment - an identity
  group under a real alignment would move every settled pin by it.

## Invariants & assumptions

- The fake `initAR` inserts a window-sized canvas as the overlay root's
  first child, as the framework does - without it no spec could see a panel
  pushed below the screen by it (as was seen on a phone).
  `installTourViewerArFakes(page, { printSizeM })` makes the print-size
  estimate report that size, one new independent window per call (the
  fakes' single camera pose carries no parallax), so the creator's size
  offer appears after three detections.
- `installTourViewerArFakes(page, { viewer: true })` hands the world parts
  a viewer at the last fix's AR pose through `getViewerCamera` (a
  position and a forward look, nothing more), so a narration circle sees
  the visitor inside it and opens its card. It is not a camera: nothing
  projects through it. A narrated text whose words would travel from its
  sign (a Reading pick, or the creator's `words: "sign"`) would start a
  travel that throws on every frame (the travel projects through the
  camera's matrices), so use the option only with texts whose words show
  at the bottom; a travel smoke stays a phone test. Without the
  option the seam is absent and the real one gives no camera, as before.
- `installTourViewerArFakes(page, { camera: true })` is for the creator's
  fingers on an item: `getViewerCamera` gives a camera that projects
  (`viewerCamera`, null until `look(eye, at, groundUp)` sets it down in
  GPS-world north, up, east), the frame updates run at the browser's own
  animation frames beside `emitFrames`, the mesh shows level ground at
  `groundUp`, and the world group's matrix is the alignment for its children
  too, so `drawnAt(id)` reads an item where it is seen. `screenOf(point)`
  says where a point is drawn in CSS px. `lookAtItem(page, id, { back, eyeM?,
groundUp? })` waits until the item is drawn, then stands south of it and
  looks at it. Without the option nothing of this is there, so the fingers'
  layer never shows in the other specs.
- The fake controller deps grant every permission and resolve `initAR`
  immediately, so the controller walks `checking → ready → running` — the
  specs prove the COMPOSED wiring, not the framework internals (those have
  their own unit suites).
- Nothing here ships: the seam override is statically stripped from
  production builds (see `src/seams.ts.md`).

## Tests

Consumed by `ar-mode.spec.js`, `ar-layout.spec.js`, `ar-finger-edit.spec.js`
and `object-editing.spec.js`. Not a test file itself; the prod-inert
guarantee it relies on is unit-tested in `src/seams.test.ts`.

## The downloaded zip

- `readZip(bytes)` returns `{ names, json }`: every entry name, and each
  JSON entry's text.
- `levelTexts(bytes)` returns the level files (`qr/*.json`) by entry name,
  as text.
- `worldManifest(text)` parses a `tour.json` text and adds its pins and
  photos in the world as `objects` (the framework's `tourObjects`: a
  station's free short texts, pictures and models). The world view
  runs the core's licensed geodesy, so the first call activates the
  licence with a `NullStorageBackend` store, as the app does at boot.
- `downloadedZip(page, index)` returns the entry names, the manifest (by
  `worldManifest`) and the level files of the n-th download in the fakes'
  `downloads`.
- `finishAndDownload(page, index)` taps Finish, waits for THIS rebuild,
  then for the Finish's own save (field test 2, F4) to land as the
  `index`-th download. The result line keeps the Finish's sentences under
  the save's status.

These moved here from `object-editing.spec.js` so that
`code-auto-move.spec.js` shares them instead of copying them.
`ar-mode.spec.js` still has its own `readDownloadedZip` (a follow-up).

- `lockFixtureCode(page)` arms the fixture's code and feeds frames until
  the gate reports that the CODE passed it (`data-gate="passed-code"`).
  Every spec that locks the fixture code uses it (the walk specs,
  `stations.spec.js` and `ar-mode.spec.js`).
- The AR start's switches: `holdInitAR = true` holds the
  next initAR until `releaseInitAR()` (the coach's "Starting AR…" stays
  up); `failNextInitAR = true` rejects the next initAR once (the start
  fails, the button offers "Try again").
