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
- `start(session, onFrame)` resolves once the frame loop runs, or without
  a loop when the session ended while `setSession` was pending or a newer
  start began meanwhile. Each XR
  frame calls `onFrame(grab, timeMs)` so the session can skip GPU readbacks
  during a frame-spacing wait.

### Error modes

- A `setSession` rejection propagates out of `start`, which sets no loop
  and leaves the canvas hidden; the session module shows the error and
  ends the session.
- The `end` listener of a session acts only while that session is the
  newest one started: the end of an older session (say one whose
  `setSession` rejected, ended after a newer start) leaves the newer
  session's loop, canvas and readback alone.

## Invariants

- The canvas shows and the frame loop runs only while a session runs.
- The scene listens for the session's `end` before it awaits
  `setSession`: that await spans a browser round trip, and an end inside
  it must still stop the loop, hide the canvas and release the readback.
  The start then shows nothing and sets no loop.
- The renderer is shared by every session, so the scene remembers the
  newest session started and ignores the end of any other.
- Starts are not serialised: two starts can overlap, and the newest one
  owns the renderer. After its `setSession` resolves, a start shows the
  canvas and sets its loop only while it is still the newest; an older
  start whose `setSession` resolves late sets nothing.

## Example

```ts
const scene = createLabScene(renderer, cameraReadback);
await scene.start(session, (grab) => {
  const shot = grab(); // this frame's camera image and pose, or null
  if (shot) frames.push(shot);
});
// session.end() later stops the loop, hides the canvas and frees the
// readback.
```

## Tests

- `burst-lab-scene.test.ts`, with a fake renderer, readback and session:
  - the loop runs during the session and cleans up at its end;
  - an end while `setSession` is pending leaves no loop and a hidden
    canvas;
  - the end of a session whose `setSession` rejected does not stop a
    newer session's loop;
  - an older start whose `setSession` resolves after a newer start's
    installs no loop, and the newer loop stays.
