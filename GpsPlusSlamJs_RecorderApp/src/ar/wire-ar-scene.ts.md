# ar/wire-ar-scene.ts

## Purpose

Attaches the recorder's scene content — visualizers, the occupancy grid,
occluders, ref-point views and QR recording — to the Three.js objects that
`initAR` produced. It is the second half of Enter-AR; `main.ts` keeps the
session negotiation and the user-facing status/error paths.

## Public API

- `wireArScene(deps: WireArSceneDeps): void` — wires every block and returns
  nothing. Teardown is not returned either: each block registers its own
  disposer with the injected scope.
- `WireArSceneDeps`:
  - `arWorldGroup: THREE.Group` — alignment-following group; all raw-WebXR
    content (frame tiles, occupancy cubes, occluders, QR) parents here.
  - `arScene: THREE.Scene`: scene root, for GPS-aligned content: the
    non-rotating camera follower and the survey points.
  - `appContainer: HTMLElement` — the `#app` dom-overlay root the stats
    overlay composites into.
  - `options: RecordingOptions` — read once, at call time (see below).
  - `viewCoverage?: boolean`: draw the measured surface as lines that show
    which spots have enough photos (a scan for a splat; default off). Not one
    of the `options`, because a recording carries those.
  - `scope: ArSessionScope` — teardown registry.
  - `resources: ArSessionResources` — slots this function fills.
  - `store: RecorderStore`: the live store, reset at each new recording.
  - `onQrCaptureTiming?`: each QR camera capture's cost, passed to
    `wireQrRecording` as `onCaptureTiming`, for the perf samples.
  - `surveyPointSources?`: whom to ask for official survey points. Absent or
    empty turns the block off; `main.ts` fills it only with
    `?surveyPoints=1`.
  - `wireQrRecording` gets `pageLocation: location`; its `hostname` picks
    the Drive proxy its QR level fetches use.

Error modes: gated blocks go through `scope.wire(name, enabled, factory)`,
which swallows a factory throw as a warning — a failed block is skipped and
the session continues without it. The two ungated blocks (alignment lerper,
camera follower) construct directly and will propagate a throw to
`handleEnterAR`'s catch, which surfaces an error and ends the XR session.

## Invariants & assumptions

- **Called only when both scene handles are non-null.** `main.ts` guards on
  `arWorldGroup && arScene`; this module does not re-check.
- **Read-once options.** Every `options` value is read at Enter-AR, never per
  frame. Toggling a setting mid-session therefore applies on the _next_
  Enter-AR — the documented behaviour of the `visualization` group. Replay is
  never gated by these toggles.
- **Ordering matters in two places.** The camera follower must be created
  before the compass cubes (they parent into its `object3D`), and inside the
  occupancy teardown the shared stack (`visualization/occupancy-stack.ts`)
  unsubscribes the feed before the visualizer and occluder it feeds are
  disposed, with `setOccupancyGrid(null)` last.
  `ArSessionScope` unwinds in reverse registration order, which preserves the
  first of these for free.
- **The occupancy grid is always built** (`scope.wire('Occupancy grid', true,
…)`); the `occupancyCubes` toggle gates only the rendered `InstancedMesh`.
  COLMAP export and other non-visualizer consumers read the grid through
  `getOccupancyGrid()`, so a no-op sink is wired when the cubes are off.
  The stack itself — grid, cubes, occluder, feed — is built by
  `visualization/occupancy-stack.ts`, the SAME function replay uses. Likewise
  the frame tiles: `visualization/frame-tile-stack.ts`, with the same
  `maxTiles` cap; here the newest tiles stay, in a replay the nearest.
- **The QR block reads the alignment live, with the GPS extent.** Its
  `readAlignment` (`readQrMintAlignment(state, tracker)`, exported for its
  test) returns the store's alignment matrix, zero, GPS fix count
  and the session's GPS extent (a `createGpsExtentTracker` per QR wiring,
  incremental, starting over by itself on a new GPS list), bounded by the
  extent of the same fixes' raw odometry, so a far-off first fix with the
  device standing still does not count as walked metres. The extent is what
  the sighting feeder needs to tell when an alignment is mature enough to
  mint a code through (40 m since D34; D28 revised); without it every code would fall
  back to the alignment at save.
- **Parenting rule:** anything whose coordinates are raw-WebXR must hang off
  `arWorldGroup`, not the scene root, so it rides the alignment matrix like
  the camera does. The camera follower and the survey points are
  deliberately at scene root: both are placed in the GPS world.
- **GPS spheres and compass cubes are 35 % less opaque** than the framework's own look (`DEBUG_OVERLAY_OPACITY_SCALE`), so the camera image behind them can be read. Live only: the teardown puts the shared marker visualizer back to 1, and a replay looks as before.
- **Measurements** (`visualization/wire-measurement-display.ts`): always
  wired, in `arContent` when the AR-space correction is on. They stay in view
  when the measuring mode is closed.
- **Survey points** (`survey-points/`): one block starts the display and the
  loading, after the occupancy grid, which gives the floor under the user.
  The loading's disposer is also in `resources.stopSurveyPointLoading`.
- **Captured frames are kept only while the frame tiles are wired.** The
  frame-tile block builds the live `FrameBlobCache` (64 MiB cap), publishes it
  in `resources.liveFrameBlobs` for `main.ts`'s capture handler to fill, and
  its disposer clears the cache and nulls the slot before the tile teardown,
  so a throwing teardown cannot leave the cache in place. With the tiles off no
  captured JPEG is held in memory.
- **Data-only deps.** There are no UI callbacks in `WireArSceneDeps`; anything
  that talks to the user belongs on the `main.ts` side of the seam. Keep it
  that way — a `showError` dep here would re-merge the two halves.

- **AR-space content correction** (`wire-ar-space-correction.ts`) is wired before the GPS markers, from `arWorldGroup`, `store` and `arSpaceCorrection.applyEnabled`, and registered on the session scope so it is disposed after everything wired later. When on, fused GPS markers go into its `arContent` group (the marker scene source is restored on teardown), and the frame tiles and the QR debug axis and cube report each raw pose write through its `onPlaced`. When off, nothing is passed on and the scene is exactly as before.
- **Revisit correction** ([`wire-revisit-correction.ts`](wire-revisit-correction.ts.md)) is wired right after it. It is gated on `revisitCorrection.enabled` (default off) through `scope.wire`, and lands in `resources.revisitCorrection` (nulled on teardown). It gets the AR-space correction's `onPlaced` as `arSpacePlaced`, and the frame tiles go through the revisit wiring's `onPlaced` alone, which hands every tile write on to the AR-space hook (so a relocalization stays applied after a later drift correction); with the revisit correction off or without a worker, the tiles go to the AR-space hook directly. The QR debug axis and cube take the same hook as the tiles (the cube is registered again at each sighting, with that sighting's time). The cyan GPS markers reach it through the marker scene source's `onFusedPlaced`, with the time their odometry pose was read; their group is `arContent`, or `arWorldGroup` itself when the AR-space correction is off. So a drift correction re-places all three alike.
- **Revisit stats row** ([`revisit-stats-row.ts`](revisit-stats-row.ts.md)): with the stats overlay and the revisit correction both on, the overlay carries the line "revisit: switch G, jump J m" (the latest stored correction), wired through `scope.wire` after the revisit correction and removed on teardown.

## Examples

```ts
const arWorldGroup = getArWorldGroup();
const arScene = getScene();
if (arWorldGroup && arScene) {
  wireArScene({
    arWorldGroup,
    arScene,
    appContainer,
    options: recordingOptions,
    scope: arSessionScope,
    resources: arSessionResources,
    store,
    onQrLevelState: (text, state) => qrHud.noteLevelState(text, state),
    onQrStateChanged: refreshQrStatus, // QR row follows the store, not only frames
  });
}
```

## Tests

Covered end-to-end through `main.ts`'s Enter-AR path rather than directly, by
the wiring suites that already pin this behaviour:

- `main.ar-follower-wiring.test.ts` — follower/lerper creation and parenting.
- `main.occupancy-cubes-wiring.test.ts` — grid always built, cube gating,
  no-op sink, teardown order, `refreshOnCameraMoveM` / `refreshIntervalMs`.
- `visualization/occupancy-stack.test.ts`, `visualization/frame-tile-stack.test.ts`
  — the shared stacks' option mapping for both the live and the replay variant.
- `main.visualization-toggles-wiring.test.ts` — each `visualization` toggle's
  effect and its read-once-at-Enter-AR semantics; the frame cache is dropped
  even when the tile teardown throws; the revisit stats row only with the
  revisit correction on, stopped on re-enter; the faint spheres and cubes, and
  the spheres back to normal after the teardown.
- `main.qr-wiring.test.ts`: QR producer wiring and teardown; with the revisit correction on, the QR debug objects and the cyan markers' scene source get its tile hook.
- `main.map-toggle-wiring.test.ts` — ref-point views' `getMap` seam.
- `wire-ar-scene.qr-alignment.test.ts`: the QR block's alignment read gives
  the GPS extent bounded by the device's own movement (a GPS line walked
  while the device moved under 5 m reads under 5 m).
- `utils/ar-session-scope.test.ts` — the teardown semantics this module leans
  on (reverse order, once-only, throw isolation).
