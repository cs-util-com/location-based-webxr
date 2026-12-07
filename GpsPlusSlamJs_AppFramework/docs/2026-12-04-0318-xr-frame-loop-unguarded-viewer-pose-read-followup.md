# XR frame loop: the one viewer pose read is not guarded - followup

Status: open, narrowed. The frame loop's own read is guarded now; the read
that runs first in a live session is three.js's, and it is not.

## What was there

- `onXRFrame` (`src/ar/webxr-session.ts`) called
  `frame.getViewerPose(referenceSpace)` with no `try`.
  - If that call threw, the whole frame threw before any frame callback or
    render ran.
  - The frame callbacks (relocalization feed, revisit-correction feed, sun
    check) take `XrFrameContext.pose` and have no guard of their own, so this
    read is the only place in the framework a throwing `getViewerPose` could
    be caught.
- The WebXR spec lets `getViewerPose` throw `InvalidStateError` only for a
  frame that is not active or not animating. Inside the frame's own callback
  that should not happen, so this is a robustness question, not a known fault.

## What was done

- The read is guarded, in `readViewerPose()`: on a throw the frame has no
  pose (`null`), the callbacks get `pose: null`, the frame still renders, and
  one warning is logged per run of throwing frames, at most five per session.
- The decision: a throwing read counts as tracking lost for
  `updateTrackingState` (it dispatches `poseLost`, like a `null` pose) rather
  than skipping the frame's tracking update. A callback that gets
  `pose: null` already reads the frame as one without a pose, so the tracking
  slice reads it the same way; a second meaning of "no pose" would need its
  own handling and tests.
- `onXRFrame` is split into named steps, which brings it under the package's
  lint `complexity` limit; the package's `--max-warnings` budget dropped by
  one.
- Tests: `src/ar/webxr-session.pose-read-guard.test.ts`. The reasoning is in
  the "Frame Loop" section of `src/ar/webxr-session.ts.md`.

## What is left, and why

- In a live session `onXRFrame` is not the first viewer pose read of the
  frame. `renderer.setAnimationLoop(onXRFrame)` with `renderer.xr.enabled`
  runs it from three.js's `WebXRManager.onAnimationFrame`, whose first
  statement reads the viewer pose with `frame.getViewerPose`, unguarded; it
  calls the loop callback only near its end (read in `three` 0.185.1,
  `src/renderers/webxr/WebXRManager.js`). `renderer.xr.getReferenceSpace()`
  returns that same space, so a frame whose read throws throws inside
  three.js, and `onXRFrame` never runs for it.
- **That throw ends the session's render loop, not one frame.** three.js's
  `WebGLAnimation.onAnimationFrame` (`src/renderers/webgl/WebGLAnimation.js`)
  calls the loop first and asks the XR session for the next frame
  (`context.requestAnimationFrame`) only after it returns. A throw skips that
  request, so no frame runs again: the view freezes and no frame callback
  runs until the session ends.
- So the guard covers a loop driven directly (tests, harnesses) and a
  three.js that stops reading the pose first; it does not make a live
  session survive the spec's throw.
- Catching three.js's read would mean wrapping the frame or the loop outside
  three.js (for example a session whose frame callback catches the throw and
  asks for the next frame itself), which is a design choice with its own
  risks: three.js's state for that frame would be half-updated. The spec
  allows the throw only for a frame that is not active or animating, which
  the frame's own callback should never see, and no occurrence is known, so
  it is left open here rather than built; the one-way failure is why it stays
  open rather than closed.
