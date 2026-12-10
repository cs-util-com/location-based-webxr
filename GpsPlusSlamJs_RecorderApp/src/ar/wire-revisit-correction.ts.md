# wire-revisit-correction.ts

## Purpose

The RecorderApp's revisit correction for one live AR session. It runs the framework's revisit correction feed ([revisit-correction-feed.ts.md](../../../GpsPlusSlamJs_AppFramework/src/ar/revisit-correction-feed.ts.md)) on the library's worker. The feed takes the session's captures, depth samples and render poses, and records each correction into the store as `revisitCorrectionReceived`. The worker feed is live-only; the framework's revisit correction registry (which re-places the frame tiles placed before the correction via `revisit-tile-placement.ts`) is wired both here for live AR and in [replay-mode.ts](../replay/replay-mode.ts.md) for desktop replay. Built once per Enter AR by [wire-ar-scene.ts](wire-ar-scene.ts.md); off by default. Needs `gps-plus-slam-js` 1.27.0 or later (the release with the `gps-plus-slam-js/revisit-worker` entry), which the framework's dependency range requires.

## Public API

- `wireRevisitCorrection({ arWorldGroup, store, enabled, licenseKey?, arSpacePlaced?, createWorker?, timeOriginMs?, now? })` returns a `RevisitCorrectionWiring` (`timeOriginMs` is the capture clock's base, `performance.timeOrigin` by default, shared by the feed's and the notes' frame times; `now` is the capture clock, `timeOriginMs + performance.now()` by default):
  - `onPlaced(object, capturedAt?)`: register a frame tile whose raw pose was just written, dated by its capture time. It is `undefined` when off. A tile without `capturedAt`, one the registry refuses (not under the group, for example; one warning per wiring) and any tile after `dispose` are not registered and go to `arSpacePlaced` directly.
  - `arSpacePlaced` (a dep): the AR-space correction's `onPlaced`. The registry calls it after every write it makes to a tile (and once at registration when it writes nothing), so a relocalization is applied on top of the revisit placement and survives the next correction. `wire-ar-scene.ts` then routes the tiles through this wiring's `onPlaced` alone.
  - `onCapture(image)`: offer a captured image (`timestamp`, `blob`, raw `position` and `rotation`) to the worker. The image goes with the last render frame's view projection, and with the recent depth sample nearest its own time when one pairs with it.
  - `onDepth(sample)`: keep the sample among the last eight.
  - `logText`: the feed's log function itself, for the copy entry, so a caller that keeps it holds the feed's text only, not the session's scene. It stays readable after `dispose`; it is `''` when the switch is off, and gives the reason when the worker did not start.
  - `startRecording(dispatchNote, onSwitchApplied?)`: start this recording's notes (below) and return their `RevisitRecordingNotes` (`finish()`, idempotent), or null with the setting off. A second call finishes the first recording's notes. `onSwitchApplied(applyMs)` hears of each dispatched switch (the perf sample counts them).
  - `dispose()`: the session end (`main.ts` calls it from the session-end callback; the AR scope calls it again at the next Enter AR). It stops following new recordings, terminates the worker (the feed logs `session end`) and freezes the tiles. It is idempotent.
- The default `createWorker` (module-private) makes the module worker from `../workers/revisit-correction.worker.ts`, or returns `null` where `Worker` is undefined.
- `DEPTH_PAIR_WINDOW_MS` (500): a depth sample further than this from a capture is not passed with it.
- Module-private `DEPTH_RING_SIZE` (8): depth samples kept for pairing (1.6 s at the default 200 ms depth interval).
- `licenseKey` defaults to the bundled community key.
- Module-private `SWITCH_FRAME_WINDOW_MS` (1000): the window before and after a switch whose longest frame is kept.
- Module-private `REVISIT_STATS_INTERVAL_MS` (60000): one stats note this often.
- Module-private `FRAME_RING_SIZE` (180): the frame times kept for the window before a switch (1 s at 120 Hz).

## Recording notes

Each is a `diagnostics/note` (`atMs` is `Date.now()`), so it is recorded only while a recording runs. `startRecording` is called by the recording's start right after `startSession`; `finish` by its Stop.

- `revisit-config`, once at the start: `started` (whether the worker started at all), `reason` (why it is off at the start, else null) and `tuning` (the effective tuning as one JSON string). Without a worker this is the only note.
- `revisit-stats`, every 60 s and at Stop: the feed's `statsDetail()` (the copy log's stats line as numbers).
- `revisit-switch`, one per correction the worker posts: `generation`, `segment`, `jumpM`, `tReceived` (when the page received it, capture clock; older recordings name it `tSwitch`), `tSwitch` (the correction's own switch time, capture clock, earlier than `tReceived`), `outcome` (`stored`, `not-stored`, `dropped`), `reason`, `objectsReplaced` (the registry's count for this correction, 0 when it applied another one, null when not stored), `applyMs` (the dispatch with every store listener it runs, the re-placement among them; on a desktop 2 to 6 ms for an apply that re-places 600 tiles, about 8 to 10 ms for 3,000 objects by the registry's perf sweep; the phone's figure is the one the copy-log shows), `beforeMaxFrameMs` and `afterMaxFrameMs` (the longest XR frame interval in `(tReceived - 1 s, tReceived]` and `(tReceived, tReceived + 1 s]`, null without frames) and `afterWindowMs` (1000, or the part of the second covered when Stop came first). It is written once the second after has passed, or at Stop.
- The frame times come from an XR frame hook of the wiring's own, on the capture clock (`timeOriginMs + elapsed * 1000`), registered only with the feature on and unregistered at `dispose`.
- A note that fails to dispatch is logged and skipped; the recording goes on.

## Invariants & assumptions

- **Off costs nothing.** With `enabled: false` there is no worker, no XR frame hook and no registry, `onPlaced` is `undefined` and `startRecording` returns null (no notes), so `wire-ar-scene.ts` passes the frame tiles exactly as before.
- **No worker means off, never synchronous.** If `createWorker` throws or returns `null`, or if the client refuses to start, the feed is off and is disposed at once. `onPlaced` is then `undefined` and the log says why.
- **One clock.** Captures and depth samples carry `performance.timeOrigin + rAF time`. The feed's XR frame hook dates render poses the same way, so the depth pairing and the correction's node times compare like for like.
- **Depth pairing.** A capture reaches the wiring after its encode, while depth keeps arriving, so the latest sample is from a later pose than the image. Of the last `DEPTH_RING_SIZE` samples, the one nearest the capture's timestamp that lies within `DEPTH_PAIR_WINDOW_MS` and carries its view's `projectionMatrix` is passed. It is shaped as the library's `RevisitDepth` (`cameraPosition`, `cameraRotation`, `projection`, `points`). The parameters rest on the defaults of depth every 200 ms and images every second: the nearest sample is then within 100 ms, and eight samples cover 1.6 s of capture latency. A capture with no pairing sample is still offered, without depth (the log's stats line counts both).
- **New recordings are followed.** At each new recording (`followRecordings`, keyed on the recording counter) the store is attached again to both the feed (which resets the segment: `new recording`) and the registry (which freezes the tiles of the old recording).
- **What is routed.** `wire-ar-scene.ts` hands this `onPlaced` the frame tiles (capture time), the QR debug axis and cube (latest sighting's time, again at each sighting) and the cyan fused GPS markers (through the marker scene source's `onFusedPlaced`, with the time their odometry pose was read, `odomCapturedAt`). The markers are placed from the raw odometry (`selectRawOdometryPositions`), so their raw pose is in the frame the registry maps. Reference points are not registered: their sphere and map marker are derived from the store on read (`ref-point-display.ts`).
- **Each tile write reaches the AR-space hook once.** The AR-space hook untracks and tracks again with the capture time; called twice for one write it would apply a relocalization twice, and not at all it would lose one.
- **Imperative state outside the store.** The feed (a worker), the registry (three.js objects) and the recent depth samples (sensor readings) are per-session handles. The corrections themselves are store actions, recorded with the session.

## Examples

```ts
const revisit = wireRevisitCorrection({
  arWorldGroup,
  store,
  enabled: options.revisitCorrection.enabled,
});
// frame tiles: wireFrameTileStack({ ..., onPlaced: revisit.onPlaced })
revisit.onCapture(capturedImage);
revisit.onDepth(depthSample);
// session end
revisit.dispose();
```

## Tests

- `wire-revisit-correction.test.ts` drives the real recorder store, the real framework feed and registry, and a fake worker. It checks:
  - off makes no worker and routes nothing;
  - with no worker, the feature is off and the log says so;
  - depth goes along only within the window and with a projection;
  - the depth sample nearest the capture time goes along, not the latest one delivered after it;
  - a correction is recorded into the action log and replays into the same correction, and check records are written as diagnostic entries;
  - it moves the tile placed before it, but not the one placed after its last node;
  - an origin reset freezes the tiles;
  - a new recording is followed: the feed and the registry attach again;
  - dispose terminates the worker and keeps the log;
  - a tile the registry refuses is skipped without a throw;
  - every tile write (the first, each re-placement, an undated tile, a refused tile) reaches the AR-space hook exactly once;
  - a correction during a recording writes one `revisit-switch` note with `applyMs`, the outcome and both frame windows, only once the second after passed;
  - the note carries the receive time and the correction's switch time apart (`tReceived`, `tSwitch`);
  - Stop writes a pending switch with the part of its window covered, and the last stats; a frame past the second after is not counted, and a window without frames is null;
  - stats every 60 s and at Stop, and a config note at the start (also without a worker; none with the setting off);
  - a second recording's notes go into that recording only, across a store reset (one store, reset between recordings);
  - the switch line reaches the session log and the check lines do not.
- `main.relocalization-wiring.test.ts` ("revisit correction session end") checks that an Enter AR with the setting off never calls `wireRevisitCorrection` (no worker, no XR frame hook), and that with it on the wiring is disposed at the session end.
