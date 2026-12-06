# main.ts

## Purpose

The composition root (flows plan M6, executing the simplification plan's
M-1): looks the DOM up once, creates the store, the AR controller and the
seams, creates the ONE explicit session object (DEC-T6) and the late-bound
hooks, and wires the five concerns in dependency order. No behaviour lives
here; the e2e suite drives the composed page.

## Public API

None (app entry point). The `data-testid` contract the e2e suite drives is
listed in `index.html.md`. The concerns and their modules:

- `print-panel.ts` - the print section (`wirePrintPanel`).
- `mode.ts` - the mode from the launch URL (`viewerModeFromSearch`).
- `wizard.ts` - the creator's guided setup: the six steps, the starter zip,
  the "open as a visitor" link (`wireWizard`).
- `setup-stage.ts` - the L5 station row and map (`wireSetupStage`, creator
  only, wired after the visitor screen so its hidden states are final).
- `host-picker.ts` - step 1's host tiles (`wireHostPicker`, creator only;
  Continue opens the link step and focuses the field).
- `link-check.ts` - the PDF's re-check of an unverified link, bound here
  to `openRemoteArchive` with the Drive proxy.
- `visitor-screen.ts` - the visitor's consent screen and the location
  gate (`wireVisitorScreen`), with `codesUsable` read from the open tour's
  levels (`tourCodesUsable`: any lockable level, false once the levels'
  read failed; M1b-1 review #2, r857 review #4) and `needsNoGps` from its
  `tour.json` (Q-QF-1; `tourChanged()` from `presentTourInfo` and from
  `presentTourLevels`, r857 review #5).
- `location-permission.ts` - wraps the AR controller's location request
  (`locationPermissionWithoutFix`) so a granted permission with no fix yet
  starts AR (M1b-1 review #1), and counts the refused requests
  (`onRefused`), handed to `wireArEntry` as `locationRefusals`.
- `creator-setup.ts` - the creator's AR setup panel: measuring, finish
  (the zip rebuild), the download (`wireCreatorSetup`); `main.ts` builds
  the object list's DOM view (`createObjectListView` over `#object-list`,
  authoring plan 2026-09-28-0953 M4) and hands it in, and binds
  `hooks.selectInView`.
- `pin-sheet.ts` - the visitor's pin sheet (B2b): `main.ts` builds it over
  `#pin-sheet`, binds `hooks.visitorTap` to it, closes it with
  `hooks.stopStations`, and in visitor mode cancels `beforexrselect` on
  `#ar-root` for the overlay's own taps (`cancelsXrSelect`).
- `model-visitor.ts` - a model's notes, its card and a toy in hand:
  `main.ts` mounts its DOM under `#ar-root` (`mountModelVisitorDom`, styles
  in `model-visitor.css`), binds `hooks.tickModelViews` to its `tick`
  (run in `hooks.tickStations`, and on a station's commit), gives
  `hooks.visitorTap` to it after the story's character (in
  `visitor-stations.ts` `routeVisitorTap`'s order)
  (`visitor-stations.ts` `characterTapped`: a tap on his figure, bubble or
  stage plays or stops his voice, and goes nowhere else; a tap that opens
  no model card goes to the pin sheet) and stops it in `hooks.stopStations`.
- `view-switch.ts`, `visitor-prefs.ts` and `visitor-prefs-slice.ts` - the
  visitor's view preference: in visitor mode `main.ts` loads the stored
  value from the page's guarded storage (`stepStore`) into the store,
  mounts the switch under `#ar-root` (fed the present station's free
  blocks once its content is set, `switchBlocks`), syncs it in
  `hooks.tickStations`, closes it in `hooks.stopStations`, and on a choice
  merges it into a fresh read of the device and writes it back
  (`storeVisitorChoice`; a refused write keeps it for the visit),
  dispatches the merged value, and says it in the walk's toast and live
  region.
- `long-text-sheet.ts` and `reading-sign.ts` - a long text's whole text:
  `main.ts` builds the reading sheet under `#ar-root` (its pictures read
  through the stations' prefetch by the asset's path, an image asset only
  (`pictureAssetPath`), a link asking while
  an AR session is live), opens it when a shown reading sign is tapped
  (the sign's `tap`, wired as `createViewerPlacement`'s `openReading`
  and reached through `world-part.ts` `tapShownWorldPart`, the `part`
  route of `routeVisitorTap`), with the station's line
  above the title (`readingSheetContent`), and closes it in
  `hooks.stopStations`.
- `narration-visitor.ts`, `narration-box.ts` and `captions-follow.ts` -
  a narrated long text: `main.ts` builds one narration visitor for the
  open tour (each text's voice, its read-along read when the text opens),
  hands the sheet its voice in `openLongText` (the block found by id in
  the open tour), and gives the viewer placement and the view switch its
  `verdictOf`. In visitor mode it builds the narration box under
  `#ar-root` (writing `narrationBox` in the page's store) and its follower,
  with one travel registry (`travel-registry.ts`) for the words that
  travel from a reading sign: the follower's `travel` builds the sign's
  surface (`travelling-box-sign.ts`) and its controller
  (`travelling-box.ts`, the knobs of `travellingBoxKnobs`: the defaults,
  or the address's `tb.*` with `?debug=1`; the texture uploaded through
  `seams.uploadTexture`), or none while there is no scene or camera (the
  words then stay at the bottom); `signOf` is `mountedReadingSign`,
  `sheetOpen` the reading sheet's, `playing` the `narrationBox` slice's.
  `hooks.tickStations` ticks the sheet's marks, syncs the follower and,
  after the world parts, runs the registry's frame; a `pointerdown` on
  `#ar-root` that is not an overlay's goes to the registry, a
  `beforexrselect` is cancelled while a finger is on the words, and
  `hooks.visitorTap` gives a select the words own to them alone. With
  `?debug=1` a visitor's travels feed the field log
  (`travelling-box-log.ts`, through `onFrame` and `onPlace`): its lines
  join the AR readout with the newest travel's cost, and the
  `#travel-log-tools` row under the readout shows Copy log (through
  `seams.copyText`), Download log (the framework's `downloadBlob`, a
  `.txt` file, for a log the clipboard cannot take) and Mark. The log is a diagnostic buffer beside the
  store, never app state. On the same path the anchor log
  (`anchor-debug-log.ts`) is started: its section is appended to the
  copied and downloaded text, and its one line (pass p95 and max, traversals
  per pass, frame p95) joins the readout. With `?qrperf=1` as well, the QR
  instrument (`qr-perf-report.ts`) is created and handed to the viewer
  pipeline and the AR entry; its report is the Copy log's next section.
  `hooks.stopStations` stops the follower (and its travel) and pauses
  every voice; the open path's `releaseTourMedia` (a
  tour's close, `tour-events.ts`) lets every voice go (`narration.reset()`).
- `viewer-placement.ts` - the viewer pipeline and the photo placement
  (`createViewerPlacement`).
- `ar-entry.ts` - the AR entry, the runtime start/end, the status line
  renderer (`wireArEntry`).
- `visitor-stations.ts` - the visitor's stations and their stories (tour
  kit plan K4, `wireVisitorStations`), wired after the viewer placement;
  `main.ts` binds `hooks.tickStations` (the visitor's stations, then the
  creator's open station, `CreatorSetup.tickStations`; each does nothing in
  the other mode; then `viewer.syncContent()`, so the present station's
  content follows the guide's verdict at once), hands the viewer placement
  `loadContent` (the stations' prefetch cache; story media only, so an
  item photo is read from the archive again on each return until item
  photos join the prefetch), and dispatches
  `showAllContentSet(true)` at boot under `?allstations=1`; `stationCodeLocked`, `unlockStationAudio` and
  `stopStations`.
- `archive-open.ts` - the open path, the gallery, the stats, the Storage
  section, the `?qr=` boot (`wireArchiveOpen`), and step 4's scan-to-open,
  which the setup panel reaches through a local late binding (the panel is
  wired before the open path).
- `have-tour.ts` - the creator page's "You already have a tour?" box on a
  phone (`wireHaveTour`, tour editor plan 2026-10-17-1816 W1), wired for a
  creator only, after the open path, over `ArchiveOpen.openFile` /
  `openLink`; "Play it" is `visitorLaunchHref` (keeps `?debug=1`) and
  "Continue setting it up" scrolls `#setup-card` into view. The computer's
  half gets its line from `have-tour.ts`'s `editorPitch(window)`:
  what the editor's Save does in this browser (PR #637 review).
- `tour-viewer-session.ts` - the session object, the store factory and
  the hooks contract they share.
- `recording-switch.ts` - the visitor's hidden switch (QR-first plan M1c):
  five taps on `#visitor-title` within three seconds reload the page with
  `debug=1&record=1`; with `record=1` (and debug) the recording box starts
  ticked, through its own `change` event.
- `authoring-recording.ts` / `recording-panel.ts` - the troubleshooting
  recording (authoring recording plan 2026-09-28-0953, M1a; a visitor's with
  `?debug=1` since M1b, tagged `tour-viewing`, its `tourViewing/*` log from
  `createViewingLog` handed to the viewer placement only where the panel is
  wired): `?debug=1` is read once, before the recording is created;
  the recording is created BEFORE the store, which is built with its backend
  and gate; the panel (a creator's, or a `?debug=1` visitor's; `main.ts`
  unhides `#recording-block` for exactly those) is wired before the AR entry, which
  asks it at each entry, and is re-rendered on every controller state change
  and store dispatch (failed writes are counted as they happen). Save flushes
  the store's write queue and hands the zip to `seams.shareOrDownloadZip`, as
  the tour zip does; the page url goes into `session.json` without its query,
  and the framework's `getBuildInfo` stamps it. The panel's `arHasRun` is
  `ctx.arSessionGeneration > 0` or a live controller status (the switch locks
  once an unrecorded session has run), and its `estimateStorage` is
  `navigator.storage.estimate` where the browser has one.
- `recording-folders.ts` / `recording-housekeeping.ts` /
  `recording-offer.ts` - the recordings across page lives (M1b): the
  recording takes its folder's Web Lock
  (`holdRecordingFolder(navigator.locks, …)`) before the folder exists and
  holds it for the page's life; where the panel is wired, the page calls
  `wireRecordingHousekeeping` (`recording-housekeeping.ts`) once at boot -
  it lists the folders, leaves the held ones alone, deletes what the cleanup
  bound names, and offers the unsaved ones (`wizard.revealStep("measure")`
  makes the offer visible), then marks `#recording-block`
  `data-housekeeping="done"`. The orphan's `session.json` is stamped like a
  live save's (query-free page url, `getBuildInfo`) and falls back to the
  page's own tag (`recordingTag`: `tour-viewing` on a visitor's page, M1b
  review #7); its hand-off goes through `seams.shareOrDownloadZip`, and one
  `createSaveGuard()` is shared by "Save the recording" and the offer.

- `summary-panel.ts` (authoring plan 2026-09-28-0953 M3b) - the summary
  after Finish over `#summary`, handed to the creator setup as `summary`.
  Its map is `() => import("./summary-map-view.js")`: the ONLY way the
  page reaches Leaflet, so a visitor never downloads it
  (`summary-map-lazy.test.ts`). Its "Start creating" clicks `#enter-ar`,
  inside the creator's own tap.

## Invariants & assumptions

- **The page must boot without `localStorage`.** The wizard's step store is
  read through `stepStoreOrUndefined()` (a try/catch around the getter):
  with site data blocked the getter throws, and a throw at this top level
  would blank the page for a visitor who had just scanned a code. Without
  a store there is no step persistence and nothing else changes. The last
  opened link is prefilled into `#link` for a creator when the input is
  empty, and `#link-status` labels it as the last tour's link (polish
  round M2, A3).
- **The gallery shows only with `?debug=1`, for a creator** (polish round
  M2): it is a transport demo, still filled (the e2e counts its images),
  never shown to a visitor.

- **Wiring order is dependency order:** print → wizard → visitor screen →
  author → viewer → AR entry → archive open. Each module hands its
  cross-module entry points to the `hooks` object (`renderArStatus`,
  `renderArEntry`, `renderAuthorReadout`,
  `tryPlaceTour`, `startAuthorPipeline`, `startViewerPipeline`,
  `storedCodeVotes` (the viewer placement's vote half for a creator's
  pipeline at a stored code; null until wired), `creatorCanStartOnCodes`
  (whether a creator may start AR without location; false until wired),
  and callers read the hooks at call time - which
  is what keeps the modules free of import cycles (`check:cycles` is in
  the gate). A hook read before its owner is wired is the no-op from
  `createUnwiredHooks()`, never a throw.
- **The open path's calls are passed at construction, not hooks:**
  `wireArchiveOpen` is wired last and takes `wireTourEvents(...)`
  (`tour-events.ts`) over the print panel, the wizard, the creator
  setup, the viewer placement, the AR entry and the mode's views
  (`tourViews`: for a visitor, `visitor-start.ts`'s page with
  `URL.createObjectURL` and `pictureProblem` for the cover, the contact
  line under `#error` (`tour-contact.ts`, also re-rendered by a
  `MutationObserver` on the error box: W2 of the tour editor plan
  2026-10-17-1816) and the visitor screen's line; for a creator, step
  3's "Tour name" field (`tour-name-field.ts`, which renames the tour
  through `setup.renameTour` when it is left - and at every Finish's
  start, `beforeFinish`, since that tap may not fire "change" - and says
  a refusal in `#tour-name-error`) and the note under the visitor link
  (`#visitor-link-note`)). The creator setup's set of codes changing
  re-reads the print step's codes directly (`print.presentCodes()`,
  follow-up F16).
- The mode (`?qr=` present = visitor, else creator; DEC-N1) is read once
  at boot (switching = reload); `?nocache=1` or a
  browser without the Cache API means no cache store (the Storage section
  hides).
- The cache is `BoundedLocalCacheStore(CacheApiStore, 5)`; Drive links go
  through the site worker's proxy (`DRIVE_PROXY_BASE_URL`, the framework's
  `utils/drive-proxy-url` for `location.hostname`: the page's own
  `/api/drive-proxy` on production and every preview, production's
  absolute URL on a dev host, which the worker's CORS allowlist admits).
- `#ar-status` and `#enter-ar` must stay DOM children of `#ar-root` (the
  DOM-overlay root; `tests/repo-config/hud-overlay-nesting.test.js`).
- The `?qr=` boot's rejection reaches the error box: a printed code is the
  one flow with no retry.
- The completion card's "Make your own tour" (`#walk-own-tour`) opens the
  start page through its own default action (inside the tap's activation)
  and ends a live AR session with the same `disable()` as the X; a failed
  end goes to the error box (`visitor-walk.spec.js`).

## Examples

`/?qr=https%3A%2F%2Fexample.com%2Ftour.zip` opens the archive on load;
pasting the same URL into the input does the same interactively.

- **`?debug=1`** (the framework's `debugUiEnabledFromSearch`) is read once
  at boot into `ctx.debug`: it unhides `#ar-debug` and is passed to the
  wizard, whose visitor link carries it on (QR near-frontal pose plan §66).

## Error reporting

The first statement after the imports is `startErrorReporting({ app: "tour-viewer", prod: import.meta.env.PROD })` (the framework's `utils/sentry-options.ts`): in a production build it starts the error service with the strict profile of the apps visitors use (errors only, no traces, an `app` tag, every report scrubbed of coordinates, map cells, long ids, quoted text and link paths). A dev server and the unit tests send nothing. The page flag `?sentry-test` sends one harmless test report. It runs after the imported modules have been evaluated, so an error thrown while a module loads is not reported.

## Tests

Driven end-to-end by `playwright-tests/*.spec.js` (streaming, fallback,
cache-hit revisit, clear cache, error paths, the faked-AR boot of both
modes, the print panel, the ready-triggered placement). The modules'
sidecars name the unit tests beneath each concern.

## Leaving with an unsaved tour file (UI round 1, U2)

The open's `confirmLeaveTour` call (an `ArchiveOpenCalls` member built
by `wireTourEvents` in `tour-events.ts`) asks `setup.leaveQuestion()`
(`finish-guard.ts`)
before another tour replaces the open one while the creator's rebuilt file
was not saved, and a `beforeunload` handler asks the browser's own question
before the page goes (partial on Android; the draft survives the rest).

## The radar

- Hands the stations the radar's elements (`walk.radar`) and the peek's
  arrow and text (`distanceArrow` through `svgElement`, `distanceText`),
  and the AR entry the walk's `debugLines`.

## World parts per frame

The frame loop calls `tickWorldParts` with the window's height, so world parts that stand on the screen get their metres per pixel.
