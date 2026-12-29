# ar-session.ts

## Purpose and API

`isWebXRSupported()` probes immersive AR before file selection.
`run.startAr(requestAr(overlay))` requests a session on the tap.
Setup, frame and graphics context failures reject the request. The course
logs them. Session exit releases the renderer and reset listener.

## Invariants

The Chromium workaround runs before the recorder's default session request.
Only local-floor is required. The overlay, camera access and CPU depth are
optional. The transparent renderer acquires the camera texture per camera
view through three.js. The first view supplies depth once per posed frame
when granted. Nothing is saved or read back into a photo. Missing or
nonfinite positions count as lost tracking.

## Tests

None: no test runs this module. `live-run.test.ts` covers the course with a
session of its own. The set-up and the end were run in a browser with a made-up
session; grants, camera, depth and overlay need an AR phone.
