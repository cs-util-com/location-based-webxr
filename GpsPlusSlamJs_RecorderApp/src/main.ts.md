# main.ts

## Purpose

Application entry point. Initializes WebXR, wires up UI callbacks, and orchestrates the recording workflow.

## Public API

This module is the entry point that runs on page load. It also exports the following for the soft-reset flow and testing:

| Export                                   | Type                     | Description                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ---------------------------------------- | ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `resetForNewRecording()`                 | `async () => void`       | Orchestrates soft reset: tears down current session (store, trackers, sync, map), ends the WebXR session (best-effort: a rejected end is logged and the reset continues; required because `initAR()` throws on a live session, so the next Enter AR must start clean), resets the one live store with `resetSlamAppState()` (every slice off the recorder's keep-list starts as in a new store), resets storage/UI state, and checks if read folder permission is still granted. |
| `getImportedRefPoints()`                 | `() => KnownGeoAnchor[]` | Returns the sidecar-imported known anchors (entries with `timestamp === 0`) from the flat `refPoints` slice via `selectImportedKnownAnchors`. Test-only seam.                                                                                                                                                                                                                                                                                                                    |
| `setImportedRefPointsForTesting(points)` | `(points) => void`       | Dispatches `setImportedRefPointEntries` into the flat `refPoints` slice; each input becomes a `RefPointEntry` with `timestamp: 0` (sidecar marker). Test-only.                                                                                                                                                                                                                                                                                                                   |
| `setCurrentScenarioName(name)`           | `(string) => void`       | Sets current scenario name (test-only).                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `handleRefPointIndexingSettled(outcome)` | `(outcome) => void`      | Terminal-outcome handler of the eager folder-import ref-point indexing pass: success → "Recovered N reference points from M recordings" as an info toast when N > 0 (visible inside AR; quiet when N = 0); error → error toast; aborted → nothing. What the start screen shows of the pass is in its own slice. Wired as the folder-manager's `onIndexingSettled` dep; exported for testing.                                                                                     |

- **The older recordings are not read beside AR:** `olderRecordings.pause()` comes before AR opens, `resume()` with every way back to the start screen.
- **The soft reset and the imported ref points:** `resetForNewRecording()` reads the imported entries (`selectImportedRefPointEntries`, the `timestamp === 0` sidecar marker) before the reset, because the reset clears the `refPoints` slice.
  - Read folder permission still granted: it sets them on the reset store and the scenario row shows their count. The finished session's own marks are not carried.
  - Permission lost, or no folder: the reset store keeps no points of a folder.
  - Either way the current scenario's points (the default scenario's when none was chosen) are then read again from the browser's storage; the reset does not wait for that.

## Internal Flow

1. **Mount the start screen** - `mountStart` with the taps of `startScreenActions`; everything it shows comes from the store. Where WebXR is missing, it offers the older recordings only, and also a page opened for a scan reads the user's own settings again
2. **Initialize UI** - Wires up button callbacks to handler functions
3. **Initialize Session Summary** - Wires up summary panel callbacks
4. **Handle folder selection** - Calls `initStorage()`, dispatches the scenarios found and loads the first one with its reference points, unless one was chosen or named before the list came (a scan for a splat has its own fixed scenario); `createOlderRecordings` holds the file handles of the opened folder, and `replayRecording(id)` starts a replay from it. From the tap until the replay stands or failed, no other replay, no AR and no recording starts. A replay that does not start is said on the page and leaves the recorder as it was
5. **Handle Enter AR** - The main button "Open AR" runs `handleEnterAR`; the start screen is hidden only once the session is open, and stays with the reason otherwise. Builds ONE `ArSessionCallbacks` struct (depth,
   optional cameraFrame, tracking {store + onRestarted/onLost/onRecovered},
   imageCapture incl. a stable `qualityAnalyzer` wrapper, the per-frame
   `onFrame` tick, `onRenderError`, which says on the status line that the 3D
   view cannot be drawn and that a running recording goes on, `onSessionEnd`) and passes it as `initAR()`'s 4th argument
   (the framework's pre-init setters were folded into `initAR` — surface
   reduction step 1). The closures read module-level `let`s at fire time, so
   resources created after init (and per recording) are picked up.
   Mid-session mutations go through one narrow seam: main's
   `activeImageQualityAnalyzer` ref (per-recording quality-gate Worker behind
   the stable `qualityAnalyzer` wrapper; fail-open `{ accept: true }` while
   null). The current recording's perf samples live in the
   session handlers (`getPerfSampleWindow()`, null between recordings):
   the `startPerfSamples` dep creates them, the
   "Perf samples" block of the AR session scope feeds them every frame
   (`wirePerfSampleFrames`, renderer read lazily through `getRenderer`), and
   `wireArScene`'s `onQrCaptureTiming` adds each QR capture's blit, readback
   and copy time. A finished window ignores late frames. `uaChPrefetch`
   starts the UA-CH read at the top of `main()`; the `recordDeviceInfo`
   dep writes the device-info note from it, `getRenderer()` and
   `getBuildInfo()`.
6. **Handle recording controls** - Start/stop recording, mark reference points
7. **Handle stop recording** - Collects summary data and shows Session Summary panel; the zip packages in the background (carrying the full session log in `diagnostics/logs.txt` and all store actions) and the summary follows the store's `sessionExport` slice (`wireSessionExportView`). Leaving the summary goes through `leaveSummary`: blocked with a toast while packaging or while the photo positions are written into the zip, confirmed after a failed packaging or while a ready zip has not been delivered (`summaryExitConfirmMessage` words the question; Stay keeps the summary), else the soft reset. One leave runs at a time and a second tap joins it; while it waits for the calculation of the photo positions to end, New Recording says "One moment". Leaving never takes the recording off the recovery list: only a verified write to the picked file, or a confirmed loss, does. `leaveSummaryForTesting(via)` drives it in tests.
   The actions of that page are wired by `wireEndPage`: "Show recording in 3D" and "Create splat" run `createEndPageActions`, and `#btn-replay-back` takes the same step back in the history as the browser's Back, so the page is there again with its data. Every recording is offered to the splat page (`createScanHandOver`); only a scan for a splat is copied without being asked (`atOnce`). A change of the permissions writes "Ready - Configure scenario" into the status on the start screen only.
8. **Scan for a splat** (`?for=splat`, read once) - the same functions with other inputs: the options are `splatScanOptions(own)` wherever the user's own would be read, the scenario is fixed, the Stop button says "Done", GPS problems go to the log only (`quietGps`), Enter AR does without the location (`SPLAT_SCAN_PERMISSIONS`, handed to every permission check), and `mountSplatScanSurface` shows the line, the photo count and why a scan ended by itself. `wireArScene` gets `viewCoverage`, and `handleImageCaptured` hands each photo to `arSessionResources.viewCoverage`, for the lines that turn green. Lost tracking and missing depth reach that surface instead of the status line. Survey points, exact positions and the debug wheel are off. Where WebXR is missing the surface is removed again, since replay needs what it hides.
9. **Block the next recording on an incomplete zip** - `wireUnfinishedRecordingsSheet` wires `createUnfinishedSheetActions` (loading through `loadUnfinishedRecordings`, which repairs the list and adds the recording folders without an entry; completing with `completeZip`, the scenario's refPoints contributor and `repairSessionFolder` as its `prepare` (the `session.json` of a recording killed before Stop); releasing with `releaseRecordingFolder`) to `wireUnfinishedSheet`, the page of the incomplete recordings, reloaded at every new recording (it follows the recording counter). The start screen reads `selectStartBlock` itself: it says "Checking for incomplete zips." until the first load answers, then leads only to that page until every card has a decision. `handleEnterAR` and the Start tap (`handleStartTap`) hold the same rule themselves (`refuseBlockedStart`), so the disabled button is not the only guard: while an incomplete zip waits for a decision (`selectStartBlock` is `undecided`), each logs and shows "Decide about the incomplete zips first". While the list is not known yet (`checking`), each shows "Checking for incomplete zips." and loads the list again through the sheet's actions (`reloadAfterRefusal`; taps refused while that reload runs share it, so they get one load and one answer, unless the recording counter moved since it started: a reset drops that reload's answer, so a tap after it starts a reload of its own; `resetMainState` forgets the running reload): a start that failed after its reset leaves the list unknown with no load running, and only a load can tell whether that start left an incomplete zip (moving the reset after the folder opened would not cover a start that fails at a later step). When that load lifts the block a toast says to tap again; when it finds a zip to decide (or fails) the decision hint is shown; a load dropped by a newer reset says nothing. `handleEnterAR` then rejects with the shown hint, so the start screen stays and Start stays hidden; the Start tap starts nothing. The test hooks start a recording without this guard. The framework's `repairSessionFolder` (`storage/repair-session-folder`) is bound with this page's user agent, query-free url and build stamp, the tag rule "an earlier save's tag, else the scenario" (`earlierTagOr`), and `rebuild: 'when-missing'`, so a `session.json` that Stop wrote is kept. `requestPersistentStorage` asks to keep the storage; its answer is only logged. `bindRecordingActive` gives the release rule whether the current store is recording, so the folder being recorded into is never deleted.

## Invariants & Assumptions

- Runs in a browser with potential WebXR support
- `main()` first installs the framework's page-wide [`guardSlidersIn(document)`](../../GpsPlusSlamJs_AppFramework/src/utils/slider-scroll-guard.ts.md), so a vertical swipe that starts on any slider (the settings modal's, the HUD debug wheel's built at runtime) scrolls instead of editing it. Held to it by the root `tests/repo-config/slider-pages-load-the-guard.test.js`.
- DOM elements exist in `index.html` (buttons, modals, etc.)
- File System Access API available (Chrome Android 132+)
- **Navigation store getter**: `initNavigation` receives `() => store` (not `store` directly) so that after soft reset the navigation module always resolves the current store instance (Bug 9 fix).
- **Reference point counts**: When displaying reference point info in status messages,
  always distinguish between unique reference points (`refPointDefs.length`) and
  total observations (`flattenRefPointsToMarks(refPointDefs).length`). Use format:
  `"N ref points (M observations)"` to avoid confusion.
- **AR-session resource lifecycle - `arSessionScope`**
  ([utils/ar-session-scope.ts](utils/ar-session-scope.ts.md)): every AR-session-scoped resource (visualizers,
  subscriptions, frame-loop handles, the lazily created map overlay) registers
  its teardown in the module-level `arSessionScope` at its creation site.
  `handleEnterAR` (after the start guard, its body `enterAr`) starts with `arSessionScope.dispose()` (the re-enter guard:
  `handleEnterAR` runs again on every cycle of going back and opening AR and
  `onBackToSetup` performs no teardown) and `resetMainState()` is
  `arSessionScope.dispose()` plus the app-lifetime resets. Disposal runs in
  reverse creation order — per block, subscriptions unwind before the
  visualizers they feed. Gated layers (stats overlay, compass cubes, frame
  tiles, live occluder, QR recording) go through
  `arSessionScope.wire(name, enabled, factory)`, which also owns the
  best-effort try/catch: a wiring failure logs a warning and recording
  continues without that layer. The occupancy-grid block is wired with
  `enabled: true` (the grid always exists for COLMAP export; only the cube
  mesh is gated), and so is the relocalization feed (the only producer of
  the recording's relocalization actions, so no setting switches it off). The cube visualizer is parented under `arWorldGroup` (NOT
  the scene root): the grid's cells are raw-WebXR coordinates that must ride
  the alignment matrix like the camera (port plan Iter 7 reparenting fix).
  **Wiring-internal handles are closure-locals** (2026-07-18 simplify-loop
  Area 6): a resource read only inside its own wire factory + disposer
  (visualizer instances, unsubscribe functions, frame-loop unregisters) lives
  as a `const` in that closure, never as a module-level `let` with a
  `x?.dispose(); x = null` teardown mirror. The handles genuinely read across
  functions live in ONE record,
  [`ar/ar-session-resources.ts`](ar/ar-session-resources.ts.md): `mapOverlay`,
  `cameraFollower`, `alignmentLerper`, `statsOverlay`, `relocalizationFeed`,
  `qrProducer`, `qrSightingFeeder`, `refPointViews`, read at FIRE time through
  `arSessionResources.<slot>`. Holding them together is what lets the scene
  wiring live outside this file; the per-RECORDING
  `activeImageQualityAnalyzer` stays a module `let` here because it is
  deliberately NOT session-scoped.
- **Scene wiring lives in [`ar/wire-ar-scene.ts`](ar/wire-ar-scene.ts.md)**:
  after `initAR` resolves, `handleEnterAR` passes the scene handles, the
  options, the scope and the resources record to `wireArScene`, which attaches
  every visualizer/grid/subscriber block. `main.ts` keeps only the session
  negotiation, the callbacks struct and the user-facing status/error paths.
- **Exact photo positions** (`?positions=exact` only, `photoPositionsStarter`): the recording handlers get what starts them, the line under the summary's title is wired, and a page that goes ends them. Without the key none of this is set up.
- **Measuring mode:** `main()` mounts it once
  ([`measuring/wire-measuring.ts`](measuring/wire-measuring.ts.md)); each
  Enter AR hands it the XR frames, after the relocalization feed, so a jump
  is known before the frame is measured with. A failure to mount leaves the
  recorder without it. The whole way from the button to Stop is pinned by
  `main.measuring-wiring.test.ts`.
- **Survey points** (`?surveyPoints=1` only, read once at module load into
  `surveyPointSources`, which is empty without the parameter): `main()` mounts
  the note ([`ui/survey-points-note.ts`](ui/survey-points-note.ts.md)),
  `enterAr` hands the sources to `wireArScene`, and `onSessionEnd` ends a
  running request. Without the parameter there is no request, no symbol and
  no note, pinned by `main.survey-points-wiring.test.ts`.
- **The AR sun check** (`?debug=1` only, like the wheel):
  created at init by [`ar/recorder-sun-check.ts`](ar/recorder-sun-check.ts.md), switched by
  the wheel's `onSunCheckChange`, and attached after `wireArScene` with
  `attachSunCheckToSession`, which detaches it at the session's end (the
  framework's session disposers) or at the scope's unwind, whichever comes first.
- **Live QR recording + debug viz** (opt-in, `recording-options.qr.enabled`;
  recorder live-QR WS-2/WS-5). When enabled, `handleEnterAR` includes the
  camera-frame group in the `ArSessionCallbacks` struct passed to `initAR`
  (`callbacks.cameraFrame.onFrame` forwards frames to the producer held in
  `qrProducer`) and, after AR init inside its own
  best-effort `try/catch`, calls `wireQrRecording` (under `arWorldGroup`) to build
  the thin RAW producer + the WS-5 debug axis+cube subscriber (teardown
  registered in `arSessionScope` like the occupancy/frame-tile layers). See
  [qr/wire-qr-recording.ts.md](qr/wire-qr-recording.ts.md). Disabled by default,
  so an existing recording is byte-for-byte unaffected.
- **Live debug-overlay toggles** (`recording-options.visualization.*`):
  `handleEnterAR` reads the four toggles ONCE at Enter-AR (toggling mid-session
  applies on the next Enter-AR; replay is never gated). Each uses the mechanism
  that fits its consumer:
  - **frameTiles** / **compassCubes** — skipped entirely when off (no
    non-visual consumer; the frame-blob cache exists only while the tiles are
    wired, so `handleImageCaptured` keeps no JPEG when they are off). The frame-tile
    teardown still runs unconditionally so turning it off cleanly removes a
    prior cycle's tiles.
  - **gpsAlignmentMarkers** — NOT skipped; `gpsEventVisualizer.setVisible(flag)`
    builds no spheres while off (and does not build them later), because their alignment-snapshot positions still feed the
    session-summary map at stop.
  - **occupancyCubes** — gates only the rendered cube `InstancedMesh`. The
    `OccupancyGrid` is **always** built, published via `setOccupancyGrid`, and
    fed by `wireOccupancyGridSubscribers`, because the COLMAP export and other
    non-visualizer consumers read it through `getOccupancyGrid()`. When off, the
    wirer gets a no-op visualizer sink so the grid still folds in every depth
    sample without allocating GPU geometry.
  - **statsOverlay** (default OFF) -
    mounts the Stats.js FPS/ms/MB panel row (the framework's
    `createPerfStatsOverlay`, `gps-plus-slam-app-framework/visualization/perf-stats-overlay`)
    into the `#app` dom-overlay root and advances it from the initAR
    `callbacks.onFrame` tick. Teardown runs via
    `arSessionScope` on re-enter (panels never stack) and in `resetMainState`
    (no frozen panels on the setup screen). The occupancy wirer additionally gets
    `onGridSize` telemetry (one `[OccupancyGrid] <n> cells` log per ~30 s) so a
    log export correlates grid growth with the fps trend.

- **Revisit alignment** (`recording-options.revisitCorrection.alignment`, default ON) reaches the live store through `createLiveRecorderStore({ readRecordingOptions: () => recordingOptions })` ([state/live-recorder-store.ts](state/live-recorder-store.ts.md)), read when each recording applies its opt-ins; the alignment switch only, the tiles follow revisit corrections either way.
- **Revisit correction** (`recording-options.revisitCorrection.enabled`, default OFF) is wired in [ar/wire-ar-scene.ts](ar/wire-ar-scene.ts.md) into `arSessionResources.revisitCorrection`. `handleImageCaptured` and `handleDepthSampleCaptured` hand it each capture and depth sample, read at fire time. Its diagnostics go into the recording zip as `diagnostics/note` actions (`revisit-config`, `revisit-stats`, `revisit-switch`, `revisit-reset`, `revisit-check`).

- **The live map is caught up on show.** `handleToggleMap` creates the overlay lazily, calls `seedMapGpsPosition` before `toggle()` to pass the latest fix from `gpsData.gpsEvents.gpsPositions` when the overlay has no position yet, toggles it, and when it ends visible refreshes the ref-point map markers and calls `recordingSessionHandlers.refreshMap()`, because the store subscribers skip the trajectory rebuild and re-centering on GPS ticks while the map is hidden. `main.map-toggle-wiring.test.ts` pins initial GPS seeding (and skipping when no fix exists or a position is already set) as well as both refreshes after the toggle, and none on hide.
- **Errors reach the start screen.** `tellError` writes the HUD's status line and, while the start screen is what the user sees, its hint too, because the screen covers the HUD.

- **Playwright hooks live in [test-utils/e2e-hooks.ts](test-utils/e2e-hooks.ts.md)**:
  main.ts only triggers `installE2eTestHooks` through a dynamic import guarded
  by `import.meta.env.DEV && !VITEST`, so the fixture scaffolding never
  reaches production bundles or the unit-test module graph. The
  `window.testHooks` key set is pinned against `REQUIRED_TEST_HOOKS` in
  `playwright-tests/test-helpers.js`.

## Examples

The module self-executes:

```typescript
// In browser, automatically runs main() on import
import './main';
```

## Tests

- Unit tests in `main.test.ts` — covering:
  - Store creation, AR flow, recording lifecycle
  - Session summary data collection
  - Progress tracking (frame/action counters)
  - Reference point deduplication (imported + scenario)
  - The revisit correction log: an Enter AR without the correction forgets the earlier session's log
  - The start block: Enter AR rejects and the Start tap starts nothing while an incomplete zip waits for a decision, each with the shown reason; while the list is being checked each shows that and reloads it (taps during a reload share it until a store reset; the next tap after it ends loads again), and the reload's end says to tap again, or asks for a decision when it finds a zip to decide or fails (`Enter AR start block`); a refused or failed one keeps the start screen
  - **Soft reset** (Issue 4): tests for `resetForNewRecording()`:
    - Calls all cleanup functions (hideSessionSummary, resetForNewSession, etc.)
    - Resets the one store
    - Keeps folder when read permission still granted
    - Carries the imported ref points across the reset, without the finished session's marks, and shows their count
    - Clears folder + imported ref points when permission lost
    - Graceful handling of permission check returning false
    - Ends the WebXR session exactly once (so the next Enter AR passes the
      `initAR()` re-entry guard) and completes the reset even when
      `endARSession()` rejects
- E2E tests in `playwright-tests/smoke.spec.js` verify the page loads
- E2E tests in `playwright-tests/session-summary.spec.js` verify post-recording summary
