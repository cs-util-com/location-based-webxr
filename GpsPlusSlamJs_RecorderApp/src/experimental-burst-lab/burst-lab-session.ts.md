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
- The session asks for `camera-access` (required) and `dom-overlay`
  (optional, the panel as root).

## Invariants

- No readback before Capture: `grab` is called only while capturing.
- The merge runs through `defer`, after the page has shown `merging`.
- A failed start, a failed merge, 60 frames in a row without a camera image
  and a session that ends mid-burst each show an error and return to idle;
  a partial burst is never merged.

## Tests

- `burst-lab-session.test.ts`, with a fake XR system, session and scene and
  the real merge on tiny frames.
