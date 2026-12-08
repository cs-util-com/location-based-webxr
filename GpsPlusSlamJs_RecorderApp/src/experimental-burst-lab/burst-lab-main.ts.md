# `burst-lab-main.ts` (EXPERIMENTAL)

## Purpose

Entry of `experimental-burst-photo-lab.html`. Builds the three.js renderer
(WebXR on the `local` reference space, nothing drawn) and the camera
readback, hands them to the scene module, and passes the scene,
`navigator.xr` and the page to the session module.

## Behaviour

- Applies the Chromium projection-layer workaround before any session.
- Per grab: the first view of the viewer pose, its camera texture
  (`acquireCameraTexture`), a full-size RGBA readback
  (`CameraBlitCapture.captureToRgba`, timed), the view's pose, the
  intrinsics from its projection matrix, and `xrCamera.timestamp` when the
  browser exposes a finite number.
- The capture target is freed when the scene releases the readback at
  the session's end.

## Invariants

- No behaviour of its own beyond the wiring; the rules live in the modules
  it wires, which carry the tests.
- The canvas is hidden outside a session; when it shows is the scene
  module's rule (`burst-lab-scene.ts`).
- Not imported by the recorder (`burst-lab-isolation.test.ts`).

## Tests

None directly: it needs a real WebXR session with camera access.
