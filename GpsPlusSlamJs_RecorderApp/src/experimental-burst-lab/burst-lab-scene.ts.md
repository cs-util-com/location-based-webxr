# `burst-lab-scene.ts` (EXPERIMENTAL)

## Purpose

The AR scene of the burst photo lab: runs a WebXR session on the renderer,
calls `onFrame` once per XR frame with the camera readback, and cleans up
when the session ends.

## Public API

- `createLabScene(renderer, readback)` returns the session module's
  `LabScene`.
  - `renderer` (`LabRenderer`): `xr.setSession`, `xr.getReferenceSpace`,
    `domElement.style`, `setAnimationLoop` and `render`, the part of
    three.js's `WebGLRenderer` the scene uses.
  - `readback` (`LabReadback`): `grab(frame, space, timeMs)` and
    `release()`.

## Invariants

- The canvas shows and the frame loop runs only while a session runs.
- The scene listens for the session's `end` before it awaits
  `setSession`: that await spans a browser round trip, and an end inside
  it must still stop the loop, hide the canvas and release the readback.
  The start then shows nothing and sets no loop.

## Tests

- `burst-lab-scene.test.ts`, with a fake renderer, readback and session.
