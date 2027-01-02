# `recording/stop-recording.ts`

## Purpose

Stopping a recording: tearing down everything that feeds it, then the ordered
flow that persists, packages and summarises what it produced.

## Public API

- `performStop(runtime, deps): Promise<readonly string[]>`: the ordered
  stop flow (below). It ends with the summary on screen and resolves to the
  summary's errors; it does NOT build the zip.
- `startPackaging(runtime, deps): Promise<boolean>`: the background zip
  build that follows (`packaging-job.ts`): to the chosen external file on
  desktop, else an OPFS export. Keeps the Blob with its session name in
  `runtime.keptZip`. When the zip went to the picked save file it counts
  the folder's files first and reads the file's size back after, and hands
  that proof to `recordingWrittenToFile` (`pending-export-marks.ts`), which
  lifts the warning and releases the recording only when the size matches
  and no file was added; a share leaves it listed. Shows a failure as an
  error toast. With `deps.startPhotoPositions` (only for `?positions=exact`)
  and a zip whose size was read back as written, the warning is lifted as
  before, but the release waits: the job calculates the photo positions, adds
  them to the same file and says when the browser copy may go
  (`photo-positions-job.ts`). Once it is over the runtime lets go of it, since
  it holds the zip of Stop in memory. With `deps.handOverScan` such a zip
  and the outcome of the release are offered to the splat page
  (`scan-handover-app.ts`), which the release does not wait for; after a
  calculation it is the zip with the positions in it. A release that was
  refused is told to the store (`zipDoubted`); nothing of the release itself
  depends on that. Never rejects. The factory calls it after `performStop` and
  again for a retry.
- `stopLiveFeeds(runtime, deps): void` — the ONE teardown for the
  feeds-a-recording cluster: the perf samples (final note), the revisit
  notes (pending switches, last stats), captures, sensor
  watches, the off-thread quality analyzer, and their HUD readouts. Every call is idempotent, so running it on
  an already-stopped session is a no-op. Imported back by the factory, which
  also calls it from `cleanupForNewRecording`.
- `stopAbsCompassHudUpdates(runtime): void` — clears the live magnetic-heading
  poll. Also imported back, because `startAbsCompassHudUpdates` calls it first
  so re-arming can never leak the previous interval.
- `imagesNotSaved(count)`, `imageCaptureFailures(count)`,
  `SESSION_JSON_NOT_SAVED`: the summary error texts (singular and plural)
  for frames and session metadata that never reached storage.
- `StopRecordingDeps` — the narrow slice of `RecordingSessionDeps` this needs;
  extends `ZipContributorDeps` with `setImageQualityAnalyzer`, `getMapOverlay`,
  `collectTrackerErrors`, `endArSession` and `startPhotoPositions`.

## The order, and why it is an order

Each step is announced in the store (`stopStepReached`), and the Stop button
shows it ("Stopping…", "Saving data…", "Closing AR…").

1. `stopping`: read the frame and depth-sample counts **before** stopping
   anything, then `stopLiveFeeds`, so nothing new is produced while the rest
   runs. Its first act writes the perf samples' final note, so the drain in
   step 3 carries it into the zip.
2. Take `endTime` **immediately**, before any async work: the metadata and the
   summary must report when recording stopped, not when the packaging
   finished.
3. `saving`: drain the frame writes (fire-and-forget at their call site) and
   **the persistence write queue** before anything reads this session's
   folder. A frame or action written moments before Stop could otherwise land
   after the zip listed the directory and silently miss it.
4. Write the session metadata (the framework's
   `storage/session-metadata-record.ts`, shared with the Tour Viewer's
   recording since 2026-09-28; this flow injects the build info and the
   query-free page url). Then note the recording on the durable
   not-yet-packaged list (`storage/pending-exports.ts`); a failed note is
   shown but does not stop the flow. A failed metadata write does not stop
   the flow either, but it becomes a summary error
   (`SESSION_JSON_NOT_SAVED`), so the user knows the zip has none or an
   empty one (the framework removes the empty file a refused write leaves,
   best effort).
5. Stop the periodic external sync AND wait for a sync already running
   (`stopAndSettle`): the final zip goes to the same file, and two writers on
   one file would race.
6. Unsubscribe the store, collect tracker errors (the TOTAL failure count,
   worded by `imagesNotSaved` for frame writes: every failed write is an
   image missing from the zip, even when later writes succeeded; the
   framework drops the empty file a refused write leaves).
   The trackers are only READ here and cleared after the summary is shown
   (step 9): a Stop retried after the tail threw reads the same counts, and
   a new Start replaces the trackers, so no count reaches the next
   recording. Then hide the map overlay, and
   read the alignment snapshots the summary needs from the AR side.
7. `closingAr`: end the WebXR session, so the camera and the render loop stop
   competing with the zip build. Then write the occluder's open mesh summary
   (`flushOccluderMeshLogs`): the occluder lives until AR exit and meshes
   only on XR frames, so no window opens after this, and the line is in the
   session log before packaging reads it into `logs.txt`.
8. Dispatch `endSession` and drain that write too, so the session's own end
   is in the zip. A drain that failed (any of the three) adds
   `FINAL_SAVE_FAILED` to the summary errors. Then `recording.failedWriteCount`
   is read FRESH (a drain can still fail writes, endSession's own among
   them): above 0 it adds `actionsNotSaved(n)`, and that count is the
   summary's `failedWriteCount`. So the system-end toast, which says "saved"
   only when the errors are empty, never says it over lost actions.
9. Build the summary (with the list of what was measured; when that list
   cannot be made it is logged and left out, and Stop goes on) and log it (the session log, `runtime.logCollector`,
   stays open until the summary is left, so it holds a packaging failure
   too), hide the recording controls, show the summary screen, clear and
   drop the failure trackers, `done`. The factory then starts `startPackaging` in the background; the
   summary shows its progress and enables Share when it is ready.

## Invariants & assumptions

- **`handleStopRecording` DELIBERATELY STAYED IN THE FACTORY.** It is the
  re-entrancy guard, and `stopInFlight` must not travel: a guard that moved
  with the flow would be re-created per call and guard nothing. It is also what
  restores the Stop button on a throw: `performStop`'s tail (end-session
  dispatch, summary build and render) is unguarded and runs _before_
  `hideRecordingControls`, so without that catch a failure leaves the recording
  controls on screen with Stop stuck on "Stopping…" — a bricked UI after a
  successful recording.
- **The sync manager is claimed before the await.** `performStop` copies it to a
  local and nulls `runtime.syncManager` _before_ awaiting, so any concurrent
  teardown (a second stop, or `cleanupForNewRecording`) sees `null` and no-ops
  instead of stopping it from under us. Defence in depth alongside the
  re-entrancy guard (Sentry issue 7319627943).
- **Slow I/O is guarded individually, not collectively.** The drains, the
  metadata write, settling the sync and ending AR each catch and log, so one
  failing does not cost the user the others, or the summary.
- **No recording is lost silently.** The leave-page warning stays on from
  Start until the zip left the page: shared or downloaded, or written to
  the picked save file (which also records `zipDelivered`). A failed packaging is shown
  (a toast, since the HUD status line sits under the summary) and offers a
  retry, and the summary cannot be left while the zip is being built, nor
  without a confirmation after a failure or with a zip never shared
  (`main.ts`'s `leaveSummary`). The recording itself stays in OPFS in every
  case.
- **A page that dies before the zip is out loses nothing.** The recording
  goes on the recovery list when its folder is created (Start), again at
  Stop before the summary shows, and comes off it only when it is released
  (`recording/unfinished-recordings.ts`: a verified write to the picked
  file, or a confirmed loss); a zip that is merely ready, or shared, does
  not release it. The setup screen's sheet shows every listed recording
  (`recording/unfinished-sheet-actions.ts`). A refused release is only
  logged: the card shows once more.
- **`latestQrAnchorOutcomes` is taken (and cleared) when the zip is ready.**
  The zip build produces them; a session with QR off writes none, so a stale
  list would be shown as if it described the recording just finished.
- **A missing `sessionMetadata.startTime` is logged and survived**, not thrown
  on. The recorded `startedAt` is then wrong (≈ `endedAt`) — a known lie,
  preferred to losing the recording's only self-description over a field that is
  missing precisely when something else has already gone wrong. See
  the framework's `storage/session-metadata-record.ts.md`.
- **Narrow deps interface**: seven of `RecordingSessionDeps`'s sixteen members,
  for the reasons in `zip-contributors.ts.md`: it documents the real dependency,
  and it avoids importing the module that imports this one.

## Examples

```ts
// In the factory — the guard stays here, the flow does not.
function handleStopRecording(): Promise<readonly string[]> {
  if (stopInFlight) return stopInFlight; // a second Stop joins the first
  setStopButtonBusy(true);
  // runStop starts a microtask later, so the guard is set before its
  // synchronous start dispatches (a listener re-entering Stop joins).
  const p = Promise.resolve()
    .then(runStop)
    .finally(() => {
      if (stopInFlight === p) stopInFlight = null; // only our own guard
    });
  stopInFlight = p;
  return p;
}

async function runStop(): Promise<readonly string[]> {
  try {
    const errors = await performStop(runtime, deps);
    launchPackaging(); // the zip builds after the summary shows
    return errors;
  } catch (err) {
    deps.getStore().dispatch(stopReset());
    setStopButtonBusy(false); // never leave the UI bricked
    throw err;
  }
}
```

## Tests

`recording-session-handlers.test.ts`: the characterisation tests, which all
drive this through `createRecordingSessionHandlers` (the stop-phase order,
the leave-page warning kept until the zip is shared or written to the save
file, the release only after a verified write, the failure toast, share, the session-mismatch
refusal and retry; and with the photo positions switched on: the release held
back, the job let go once it is over, what only the zip has kept under this
recording's name, none started for a zip that is not proven whole, Share, a new recording
and the page ending them). **None of them was edited
when this module was extracted**, which is what makes them evidence that the
extraction preserved behaviour rather than a description of it.

They are organised by handler, so the stop-flow ones live under
`describe('handleStopRecording')`. A test added for this module directly can
call `performStop(runtime, deps)` with a fake `StopRecordingDeps` — that seam
exists precisely so it can be, and it is narrow enough to fake in a few lines.
