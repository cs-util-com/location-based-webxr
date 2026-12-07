# `burst-lab-main.ts` (EXPERIMENTAL)

## Purpose

Entry of `experimental-burst-photo-lab.html`. Builds the three.js renderer
(WebXR on the `local` reference space, nothing drawn) and the camera
readback, and passes them, `navigator.xr` and the page to the session
module.

## Behaviour

- Applies the Chromium projection-layer workaround before any session.
- Per grab: the first view of the viewer pose, its camera texture
  (`acquireCameraTexture`), a full-size RGBA readback
  (`CameraBlitCapture.captureToRgba`, timed), the view's pose and the
  intrinsics from its projection matrix.
- The capture target is freed when the session ends.

## Invariants

- No behaviour of its own beyond the wiring; the rules live in the modules
  it wires, which carry the tests.
- The canvas is hidden outside a session. The scene listens for the
  session's `end` before it awaits `setSession`, so an AR end during the
  start still stops the render loop and hides the canvas, and the start
  then shows nothing.
- Not imported by the recorder (`burst-lab-isolation.test.ts`).

## Tests

None directly: it needs a real WebXR session with camera access.
