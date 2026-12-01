# revisit-correction-feed.ts

## Purpose

Runs the library's revisit correction client (`createRevisitCorrectionClient`) on a module worker for one AR session: it feeds the session's captures and every XR frame's raw camera position, starts a new segment whenever the app knows the raw frame moved, and dispatches each correction the worker posts into the store as `revisitCorrectionReceived`. That action is in the `gpsData` slice, so it is recorded with the session, and the revisit correction registry ([revisit-correction-registry.ts.md](revisit-correction-registry.ts.md)) re-places content from it. Every check record the worker reports also goes into the store as a `diagnostics/note` of kind `revisit-check` (a module constant), so a recording carries the stage times, lag and counts of each check. Live only today: only the RecorderApp's live AR session runs it.

## Public API

- `createRevisitCorrectionFeed({ createWorker, licenseKey, tuning?, now?, maxLogLines? })`: `createWorker` makes the module worker (a file that calls `runRevisitWorker(self)`); `now` is the capture clock (epoch ms, `performance.timeOrigin + performance.now()` by default); `maxLogLines` bounds the log (3000 by default, about 100 minutes of one check line per 2 s capture; `RangeError` when not a positive integer).
- `startRevisitCorrectionFeed(options & { timeOriginMs? })`: the same plus an XR frame hook (`registerXrFrameUpdate`) that passes every frame's raw viewer position (`rawCameraPose`) and its first view's projection to `renderPose` at `timeOriginMs + elapsed * 1000`; its `dispose` also unregisters the hook. No hook when the feed is off. A frame whose viewer pose cannot be read is skipped, with one `frames skipped: the viewer pose is unreadable` line per run of such frames.
- The feed:
  - `isEnabled()`: false without a worker, after a refused start, once the client stopped and after `dispose`.
  - `attach(store)`: dispatch into `store` and follow its `selectOdometryFrameMoves`; attaching a second store (a new recording) resets the segment. Returns the detach.
  - `offerCapture(capture, { projection?, depth? })`: post a capture (`{ timestamp, blob, position, rotation }`, the recorder's captured image) with its view's 16-number projection (by default the last one `renderPose` was given) and optional depth; true when posted (the client throttles to its ingest interval); false without any projection. A capture skipped for no projection yet or as malformed is counted by reason and logged the first time per reason.
  - `renderPose(t, position, projection?)`: one render-frame raw position at `t` (capture clock), with the frame's view projection when known (a 16-number copy is kept for the next capture, so the platform's array is never held past the frame).
  - `logText()`: the log, one line per event, then a stats line (`stats: posted N, throttled N, corrections N, worker resets N, posted with depth N, without depth N, skipped: <reason n, ...|none>`) once the client started.
  - `stats()`: the client's counters, `null` when it never started.
  - `dispose()`: the session end: logs it, detaches and terminates the worker; idempotent.
- `RevisitCaptureLike`, `RevisitCorrectionFeedOptions`, `RevisitCorrectionFeed`: the types.

## Invariants & assumptions

- **Off, never synchronous.** A `createWorker` that throws or returns `null`, a client that refuses to start (`TypeError`, `RangeError`, a missing license), and a client that stopped (`stats().stopped`, which the client also reports once as a `refused` record with a `stopped: ` reason: an init refusal such as a license failure, a worker error) turn the feature off with one log line and one warning. Nothing then runs on the main thread. The stop is checked on every check record, correction and capture, and at most once a second on render frames (`FRAME_STOP_CHECK_INTERVAL_MS`): the client reports its stop as a check record anyway, and a stats object per frame would cost for nothing. Once off, the XR hook returns before it reads the viewer pose.
- **App-driven resets carry a capture-clock time** (`resetSegment(reason, now())`): a change of `selectOdometryFrameMoves` (`odometry frame moved`) and a store swap (`new recording`). Pose jumps are the client's own, from `addRenderPose`.
- **Stale corrections are dropped.** A correction whose first node lies at or before the last app-driven reset was solved in the old frame and was in flight; it is logged and never dispatched (so never recorded). The registry also ignores corrections of segments before a frame move, so a correction the store still holds cannot reach new content.
- **Frames carry no width or height**; late captures are the worker's to drop.
- **The log never claims a correction the store did not take:** after the dispatch the feed reads `selectRevisitCorrection` back; a different generation logs `not stored: no GPS zero yet` (the reducer ignores corrections before the GPS zero) or `not stored: the store kept another correction`.
- **Never throws into the app:** a dispatch failure is logged; a store listener only compares a counter and posts a message.
- **The log is a diagnostic buffer** for the copy entry, bounded to `maxLogLines`, outside the store on purpose: it is transient text about a worker, not something a view, a replay or an undo reads. Lines: one per check record (`checked`, `throttled`, `stored`, `solved (held)`, `solved (switched, generation, jump)`: decode, extract, match and solve ms, lag, features, eligible, compared, skipped and accepted counts), `switch` (generation, segment, jump, kept of all edges, nodes), `not stored`, `skipped capture`, `refused a switch` (jump, reason), `refused` (a capture or a solve), `dropped capture`, `reset by the worker` (segment, reason), `reset` (the app's cause), `dropped correction`, `frames skipped`, `off`, `session end`; each starts with the UTC clock time.

## Examples

```ts
const feed = startRevisitCorrectionFeed({
  createWorker: () =>
    new Worker(new URL('./revisit-correction.worker.ts', import.meta.url), {
      type: 'module',
    }),
  licenseKey,
});
feed.attach(store);
feed.offerCapture(capturedImage, { depth });
// Session end:
feed.dispose();
```

## Tests

- `revisit-correction-feed.test.ts`: a posted correction reaches the store; a frame move resets at the capture clock and other actions do not; every segmenting action (tracking restart, AR loop closure, relocalization) resets even with no pose jump, the library's required app contract; a correction solved before the reset is dropped and the next segment's goes through; a store swap resets and dispatches into the new store only; dispose terminates once; a worker that cannot be created (throw, `null`) means off; an init refusal and a worker error turn it off with one line; a capture crosses with pose, projection and depth and a malformed one is skipped; a bare capture takes the last render frame's projection and is not posted before one; refusals and worker resets are logged; one compact line per checked, throttled and solved record; every check record is recorded as a JSON-safe diagnostics note; the stats line carries the client counters, depth pairing and skips by reason; a correction the store did not take (no GPS zero) is logged as not stored; the projection is copied; the log is bounded and the default holds 3000 lines; the XR hook feeds every frame on the capture clock so a jump resets at the last pose before it; a stopped feed reads no viewer pose; one line per run of unreadable frames.
- `revisit-correction-feed.frames.test.ts`: render frames ask the client whether it stopped at most once a second (the client is wrapped through a module mock, so it has its own file).
- `revisit-correction-feed.property.test.ts`: any interleaving of frame moves and corrections leaves exactly the corrections newer than the last move, in order, and one reset per move at its time.
