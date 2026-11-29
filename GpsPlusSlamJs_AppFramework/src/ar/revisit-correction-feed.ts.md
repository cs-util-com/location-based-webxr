# revisit-correction-feed.ts

## Purpose

Runs the library's revisit correction client (`createRevisitCorrectionClient`) on a module worker for one AR session: it feeds the session's captures and every XR frame's raw camera position, starts a new segment whenever the app knows the raw frame moved, and dispatches each correction the worker posts into the store as `revisitCorrectionReceived`. That action is in the `gpsData` slice, so it is recorded with the session, and the revisit correction registry ([revisit-correction-registry.ts.md](revisit-correction-registry.ts.md)) re-places content from it live and in a replay.

## Public API

- `createRevisitCorrectionFeed({ createWorker, licenseKey, tuning?, now?, maxLogLines? })`: `createWorker` makes the module worker (a file that calls `runRevisitWorker(self)`); `now` is the capture clock (epoch ms, `performance.timeOrigin + performance.now()` by default); `maxLogLines` bounds the log (300 by default; `RangeError` when not a positive integer).
- `startRevisitCorrectionFeed(options & { timeOriginMs? })`: the same plus an XR frame hook (`registerXrFrameUpdate`) that passes every frame's raw viewer position (`rawCameraPose`) and its first view's projection to `renderPose` at `timeOriginMs + elapsed * 1000`; its `dispose` also unregisters the hook. No hook when the feed is off.
- The feed:
  - `isEnabled()`: false without a worker, after a refused start, once the client stopped and after `dispose`.
  - `attach(store)`: dispatch into `store` and follow its `selectOdometryFrameMoves`; attaching a second store (a new recording) resets the segment. Returns the detach.
  - `offerCapture(capture, { projection?, depth? })`: post a capture (`{ timestamp, blob, position, rotation }`, the recorder's captured image) with its view's 16-number projection (by default the last one `renderPose` was given) and optional depth; true when posted (the client throttles to its ingest interval); false without any projection. A malformed capture is skipped with one warning.
  - `renderPose(t, position, projection?)`: one render-frame raw position at `t` (capture clock), with the frame's view projection when known (kept for the next capture).
  - `logText()`: the log, one line per event.
  - `stats()`: the client's counters, `null` when it never started.
  - `dispose()`: the session end: logs it, detaches and terminates the worker; idempotent.
- `RevisitCaptureLike`, `RevisitCorrectionFeedOptions`, `RevisitCorrectionFeed`: the types.

## Invariants & assumptions

- **Off, never synchronous.** A `createWorker` that throws or returns `null`, a client that refuses to start (`TypeError`, `RangeError`, a missing license), and a client that stopped (`stats().stopped`, which the client also reports once as a `refused` record with a `stopped: ` reason: an init refusal such as a license failure, a worker error) turn the feature off with one log line and one warning. Nothing then runs on the main thread. The stop is checked on every render frame, check record and correction.
- **App-driven resets carry a capture-clock time** (`resetSegment(reason, now())`): a change of `selectOdometryFrameMoves` (`odometry frame moved`) and a store swap (`new recording`). Pose jumps are the client's own, from `addRenderPose`.
- **Stale corrections are dropped.** A correction whose first node lies at or before the last app-driven reset was solved in the old frame and was in flight; it is logged and never dispatched (so never recorded). The registry also ignores corrections of segments before a frame move, so a correction the store still holds cannot reach new content.
- **Frames carry no width or height**; late captures are the worker's to drop.
- **Never throws into the app:** a dispatch failure is logged; a store listener only compares a counter and posts a message.
- **The log is a diagnostic buffer** for the copy button, bounded to `maxLogLines`, outside the store on purpose: it is transient text about a worker, not something a view, a replay or an undo reads. Lines: `switch` (generation, segment, jump, kept of all edges, nodes), `refused a switch` (jump, reason), `refused` (a capture or a solve), `dropped capture`, `reset by the worker` (segment, reason), `reset` (the app's cause), `dropped correction`, `off`, `session end`; each starts with the UTC clock time.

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

- `revisit-correction-feed.test.ts`: a posted correction reaches the store; a frame move resets at the capture clock and other actions do not; a correction solved before the reset is dropped and the next segment's goes through; a store swap resets and dispatches into the new store only; dispose terminates once; a worker that cannot be created (throw, `null`) means off; an init refusal and a worker error turn it off with one line; a capture crosses with pose, projection and depth and a malformed one is skipped; a bare capture takes the last render frame's projection and is not posted before one; refusals and worker resets are logged; the log is bounded; the XR hook feeds every frame on the capture clock so a jump resets at the last pose before it.
- `revisit-correction-feed.property.test.ts`: any interleaving of frame moves and corrections leaves exactly the corrections newer than the last move, in order, and one reset per move at its time.
