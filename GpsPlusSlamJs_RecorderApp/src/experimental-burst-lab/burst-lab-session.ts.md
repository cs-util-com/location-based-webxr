# `burst-lab-session.ts` (EXPERIMENTAL)

## Purpose

The WebXR flow of the burst photo lab: check for AR, start and stop the
session, read back the burst after Capture (honouring frame spacing and
skipping duplicate camera images), end AR when it is full, run the merge,
and export the last completed burst as a ZIP via
`storage/share-or-download.ts`.

## Public API

- `createBurstLab(deps)` returns `{ checkSupport, toggle, capture, save }`.
  - `deps`: `xr` (or undefined), `overlayRoot`, `scene` (starts the
    session and calls `onFrame(grab, timeMs)` per XR frame), `view`,
    `settings`, `defer`, and optional `exportZip` (defaults to
    `shareOrDownloadBlob(blob, filename, ZIP_FILE_TYPE)`).
- The session requires `camera-access` and `dom-overlay` (the panel as
  root): the Capture button lives in the panel, so a session without the
  overlay could not take a burst. A browser that cannot give both refuses
  the session with `NotSupportedError`, and the page says that the lab
  needs camera access together with the panel overlay. Only the session
  request is mapped this way: a `NotSupportedError` from the scene start
  keeps the browser's own text.

## Invariants

- No readback before Capture, and no readback while `timeMs` is within the
  configured `spacingMs` interval of the last kept frame: `grab` is called
  only when capturing and `collector.readyFor(timeMs)` is true.
- Capture refuses settings over the memory budget with an error and keeps
  AR running: the page never offers them, but a browser can restore a form
  state it never offered.
- The merge starts once AR has ended, so the immersive teardown never
  waits behind a merge that holds the main thread for seconds: on
  whichever comes first of `endSession()` resolving and the session's
  `'end'` event, and only once, so an `end()` that never settles does not
  lose the burst.
- The merge runs through `defer`, after the page has shown `merging`, using
  the settings captured at the start of the burst (scale and the merge
  picked for 1x) and the collector's `skippedDuplicates` count.
- `save()` is a no-op before a merge succeeds or while another save is in
  flight; it locks the Save button via `view.setSaving(true/false)`, yields
  once through `defer` so `Saving...` paints before the synchronous PNG
  encoding starts, and reports each outcome: `Burst zip handed to the share
sheet.`, `Burst zip saved.` (download), `Burst zip was not saved.`
  (cancelled) and `Could not save burst: ...` (error).
- The last export keeps 8-bit RGBA copies of the frames (`exportFrameOf`),
  not the float frames: those are three times larger and outside the
  merge's memory budget. The copies stay until the next merge succeeds
  (16 frames at 512 px hold about 17 MB), so Save keeps working while a new
  burst is captured.
- A failed start, a failed merge, more than 60 frames in a row without a
  new camera image, and a session that ends mid-burst each show an error
  and return to idle; a partial burst is never merged. A frame without a
  new camera image is one without a grab (`No camera image arrived`) or
  one the collector skips as a duplicate (`the camera image is not
changing`): Stop AR is disabled while capturing, so a camera stream that
  stops advancing must end the capture itself.
- A start that fails after the session was granted (the scene does not
  start) drops and ends that session, so no session stays open behind an
  idle page. The error and the idle state are shown first, and only the
  current session's `end` event resets the page, so a late end of the
  dropped session cannot overwrite a newer start.
- Each start counts as an attempt. A scene start that fails after a newer
  start began leaves that newer session, its state and its status alone,
  and only ends its own session.
- AR that ends while the scene is still starting leaves the page idle: the
  start does not switch it to running when the scene start resolves.
- A result the view cannot draw (no 2D canvas context) is a failed merge:
  the error is shown, never "Done", and `lastExport` is not updated.
- A `session.end()` that rejects fires no `end` event: the session is
  dropped. During a merge nothing else changes (the merge keeps its frames
  and sets the state); otherwise the page returns to idle and shows the
  error, unless an error (no camera image) is already on screen. The
  error reads "AR may already have ended": a reject almost always means the
  session is gone. In theory a session could stay live after `end()`
  rejects; the page would then be idle with AR still running, and the next
  Start would ask for a second session. No browser is known to do this.

## State

The session, the burst collector, the last export payload and the lab state
are WebXR handles and per-capture scratch, and live in the closure for the
page's lifetime; the lab page has no Redux store (no document, no undo, one
view). If the lab page outlives the experiment, the lab state moves into a
small store; see
[burst-lab store follow-up](../../docs/2026-12-06-1530-burst-lab-store-followup.md).

## Tests

- `burst-lab-session.test.ts`, with a fake XR system, session, scene and
  export handler, and the real merge and ZIP builder on tiny frames (a
  pass-through spy on `buildBurstExportZip` shows that no PNG is encoded
  before the deferred callback runs, and a session whose end is still
  pending starts no merge until it resolves or its `'end'` event fires,
  and then only one).
