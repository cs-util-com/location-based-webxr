# XR frame loop: the one viewer pose read is not guarded - followup

Status: open. The live risk is three.js's own unguarded viewer pose read; no
guard inside the framework's frame loop can reach it.

## What is left, and why

- In a live session the framework's `onXRFrame` (`src/ar/webxr-session.ts`)
  is not the first viewer pose read of a frame.
  `renderer.setAnimationLoop(onXRFrame)` with `renderer.xr.enabled` runs it
  from three.js's `WebXRManager.onAnimationFrame`, whose first statement
  reads the pose with `frame.getViewerPose`, unguarded, with the space that
  `renderer.xr.getReferenceSpace()` returns; it calls the loop only near its
  end (`three` 0.185.1, `src/renderers/webxr/WebXRManager.js`).
  - So a frame whose read throws throws inside three.js, and `onXRFrame`
    never runs for it.
  - A frame whose read does not throw cannot throw in `onXRFrame`'s later
    read of the same frame and space, so a `try` there is unreachable and
    `onXRFrame` keeps a plain read.
- **Any throw that escapes the frame ends the session's render loop, not one
  frame.** three.js's `WebGLAnimation.onAnimationFrame`
  (`src/renderers/webgl/WebGLAnimation.js`) calls the loop first and asks the
  XR session for the next frame (`context.requestAnimationFrame`) only after
  it returns. A throw skips that request: the view freezes and no frame
  callback runs until the session ends. This holds for three.js's own pose
  read and for every unguarded step of `onXRFrame` alike (the scene's render
  is guarded, `renderScene`), so the one-way
  failure is a property of the loop, not of `getViewerPose`.
  - `src/ar/xr-frame-loop.ts` says this correctly: a throwing app callback
    must not "kill the scene render for the whole session".
    `src/ar/frame-loop.ts` says the same of `runFrameUpdates` but ends "for
    the whole frame", which understates it; that wording is left to fix.
- The WebXR spec allows `InvalidStateError` from `getViewerPose` only for a
  frame that is not active or not animating, or a reference space from
  another session. The frame's own callback should see none of the three
  (and three.js reads with the space `renderer.xr.getReferenceSpace()`
  returns, the same one the loop reads with), and no occurrence is known.
  The one-way failure is why the item stays open.
- **The fix needs a wrapper outside three.js**, for example a session whose
  frame callback catches the throw and asks for the next frame itself. That
  is a design decision with its own risk: three.js's state for that frame
  would be half-updated.
- A three.js version that calls the loop before reading the pose would make
  a guard inside `onXRFrame` reachable; check this on each three.js upgrade.
