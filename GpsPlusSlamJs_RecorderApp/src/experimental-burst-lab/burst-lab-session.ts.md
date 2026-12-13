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
- Each grab becomes a frame through `frameOfGrab` with the crop size
  captured at the start of the burst: the whole WebXR camera image or its
  centre square, 8-bit.
- Capture refuses settings over the memory budget with an error naming
  the frames, size, scale and method, and keeps AR running: the page
  never offers them, but a browser can restore a form state it never
  offered.
- The page decides whole frames at the nominal 886 x 1920. The first
  frame of a whole-frame burst gives the real size: a burst over the
  budget at that size stops there, before the frame is held, with an
  error naming the real size, and AR keeps running. The error advises 8
  frames or a square crop when 8 frames fit at that size, else a square
  crop alone.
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
  encoding starts, and reports each outcome: `Burst zip handed to the
share sheet.`, `Burst zip saved.` (download), `Burst zip was not saved.`
  (cancelled) and `Could not save burst: ...` (error).
- The last export keeps the burst's own 8-bit frames (16 whole frames
  hold about 109 MB). The new burst drops them and calls
  `view.dropBurst()` when it keeps its first frame, so the session holds
  one burst at a time; Save is off until the new burst has a result. A
  burst refused at its first frame leaves the last one saveable.
  The page disables Capture while a save runs (`view.setSaving`), and
  `capture()` ignores a click that still arrives, without a message, so
  a save and a new burst are never live together. A save that fails
  frees Capture as one that succeeds does.
- A frame of another size than the burst's first (the phone turned
  mid-burst) ends the burst and AR with the size message of
  `assertSameFrameSize`, starting in upper case, and `AR ended.`; it is
  never kept or merged.
- A failed start, a failed merge, a camera image that does not arrive or
  stops changing (below), and a session that ends mid-burst each show an
  error and return to idle; a partial burst is never merged. Stop AR is
  disabled while capturing, so a camera stream that stops advancing must
  end the capture (and AR) itself:
  - a frame without a camera image (the grab returns null: no viewer
    pose while AR has lost tracking, or no camera access) more than
    `CAMERA_STALL_MS` (3 s) plus the spacing after the last frame that had
    one, or after the burst's first attempt while none had (`No camera
image with a pose for about 3 s: AR lost tracking, or camera access was
not granted. AR ended.`). Any image restarts this bound, a repeated one
    too, so frames without an image mixed with repeats never add up; a
    repeat keeps its own bound below. The bound is in time, not frames:
    the XR loop runs at 30-60 Hz, so a count of frames would end a burst
    inside a 1-2 s loss of tracking. One time bound since the last image
    was chosen over resetting a frame count on every image, which fixes
    the mixing but still ends a burst after 1 s of lost tracking at 60 Hz;
  - a duplicate the collector skips more than `CAMERA_STALL_MS` (3 s)
    plus the spacing after the last kept frame's `timeMs` (`No new camera
image for about 3 s: the camera image is not changing (a stalled camera,
or a scene too still to tell frames apart)`). A duplicate is never kept,
    so every XR frame past the spacing checks again: a bound in frames
    would end a burst after 1-2 s at any spacing. A kept frame restarts
    the bound.
  - Both bounds say "about 3 s": the give-up comes up to the spacing (at
    most 200 ms) later. The 3 s is provisional, not measured on a phone:
    2 s would end a burst inside a 2 s loss of tracking, and 5 s would
    keep a tester without camera access waiting longer; any value in that
    range keeps the design.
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
  and then only one). It runs the 1x method picked in the settings (both
  methods in turn, so neither a dropped pick nor a hard-coded method
  passes). It also captures, merges and exports 16 whole
  non-square frames end to end, drops the last burst when the new one
  keeps its first frame, keeps it saveable when the new one is refused at
  its first frame, refuses a burst of mixed frame sizes at the frame
  that differs, ignores Capture while a save runs and frees it when the save
  succeeds or fails, and advises 8 frames
  or a square crop for a whole frame that fits at 8 frames (1080 x 2000
  px) but only a square crop when even 8 frames are over (1080 x 2400
  px). The frozen-camera bound is covered at spacings of 0 and 100 ms: a
  stall up to 3 s plus the spacing keeps capturing and the burst still
  merges, one past it gives up with the message, and a kept frame in the
  middle of repeats restarts the bound. The missing-image bound is
  covered the same way at 0 and 100 ms: frames without an image up to 3 s
  plus the spacing after the first attempt keep capturing and 1 ms past
  it gives up with the exact message, a pause of missing images shorter
  than the bound after a kept frame keeps capturing and the burst still
  merges, and missing images alternating with repeats for 2.9 s do not
  add up.
