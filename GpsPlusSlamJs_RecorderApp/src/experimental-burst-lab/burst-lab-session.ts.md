# `burst-lab-session.ts` (EXPERIMENTAL)

## Purpose

The WebXR flow of the burst photo lab: check for AR, start and stop the
session, read back the burst after Capture, end AR when it is full and run
the merge.

## Public API

- `createBurstLab(deps)` returns `{ checkSupport, toggle, capture }`.
  - `deps`: `xr` (or undefined), `overlayRoot`, `scene` (starts the
    session and calls `onFrame(grab)` per XR frame), `view`, `settings`
    and `defer`.
- The session requires `camera-access` and `dom-overlay` (the panel as
  root): the Capture button lives in the panel, so a session without the
  overlay could not take a burst. A browser that cannot give both refuses
  the session with `NotSupportedError`, and the page says that the lab
  needs camera access together with the panel overlay. Only the session
  request is mapped this way: a `NotSupportedError` from the scene start
  keeps the browser's own text.

## Invariants

- No readback before Capture: `grab` is called only while capturing.
- Capture refuses settings over the memory budget with an error and keeps
  AR running: the page never offers them, but a browser can restore a form
  state it never offered.
- The merge runs through `defer`, after the page has shown `merging`.
- A failed start, a failed merge, 60 frames in a row without a camera image
  and a session that ends mid-burst each show an error and return to idle;
  a partial burst is never merged.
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
  the error is shown, never "Done".
- A `session.end()` that rejects fires no `end` event: the session is
  dropped. During a merge nothing else changes (the merge keeps its frames
  and sets the state); otherwise the page returns to idle and shows the
  error, unless an error (no camera image) is already on screen. The
  error reads "AR may already have ended": a reject almost always means the
  session is gone. In theory a session could stay live after `end()`
  rejects; the page would then be idle with AR still running, and the next
  Start would ask for a second session. No browser is known to do this.

## State

The session, the burst collector and the lab state are WebXR handles and
per-capture scratch, and live in the closure for the page's lifetime; the
lab page has no Redux store (no document, no undo, one view). If the lab
page outlives the experiment, the lab state moves into a small store; the
follow-up is filed in
[the burst lab store follow-up](../../docs/2026-12-06-1530-burst-lab-store-followup.md).

## Tests

- `burst-lab-session.test.ts`, with a fake XR system, session and scene and
  the real merge on tiny frames.
