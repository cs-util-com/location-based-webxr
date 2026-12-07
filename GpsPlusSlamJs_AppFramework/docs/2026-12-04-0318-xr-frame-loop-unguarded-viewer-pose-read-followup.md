# XR frame loop: the one viewer pose read is not guarded - followup

Status: done. `onXRFrame` now reads the viewer pose in `readViewerPose()`
inside a `try`; a throw counts as tracking lost. Nothing is left open.

## What was there

- `onXRFrame` (`src/ar/webxr-session.ts`) called
  `frame.getViewerPose(referenceSpace)` with no `try`.
  - If that call threw, the whole frame threw before any frame callback or
    render ran.
  - The frame callbacks (relocalization feed, revisit-correction feed, sun
    check) take `XrFrameContext.pose` and have no guard of their own, so this
    read is the only place a throwing `getViewerPose` could be caught.
- The WebXR spec lets `getViewerPose` throw `InvalidStateError` only for a
  frame that is not active or not animating. Inside the frame's own callback
  that should not happen, so this is a robustness question, not a known fault.

## What was done

- The read is guarded: on a throw the frame has no pose (`null`), the
  callbacks get `pose: null`, the frame still renders, and one warning is
  logged per run of throwing frames.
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
