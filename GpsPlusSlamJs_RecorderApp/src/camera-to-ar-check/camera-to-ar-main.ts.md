# `camera-to-ar-main.ts`

## Purpose

Entry of `camera-to-ar-check.html`: gives the flow the real camera, WebXR, a
three.js scene with one mark, and the clipboard.

## Invariants

- The session options are the framework's `buildSessionOptions` with its
  defaults: what the recorder asks for with its default settings (camera
  access, depth, dom-overlay, `local-floor`).
- The framework's Chromium workaround runs before any session, as in the
  recorder.
- The renderer is made before the tap. Without WebGL the camera part still
  works and a start lists the error.
- An error in a frame ends the session and is listed.
- The mark is placed once per session, one metre ahead of the first pose.

## Tests

`playwright-tests/camera-to-ar-check.spec.js` loads the page and starts
without AR. The scene in AR needs a phone.
