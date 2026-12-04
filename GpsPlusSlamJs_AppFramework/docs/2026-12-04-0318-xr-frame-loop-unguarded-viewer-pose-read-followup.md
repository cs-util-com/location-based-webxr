# XR frame loop: the one viewer pose read is not guarded - followup

Status: open. The XR frame loop reads the viewer pose once per frame and
hands it to every `registerXrFrameUpdate` callback (`XrFrameContext.pose`);
that one read has no guard.

## What is there

- `onXRFrame` (`src/ar/webxr-session.ts`) calls
  `frame.getViewerPose(referenceSpace)` with no `try`.
  - If that call throws, the whole frame throws before any frame callback or
    render runs.
  - The frame callbacks (relocalization feed, revisit-correction feed, sun
    check) take `XrFrameContext.pose` and have no guard of their own, so this
    read is the only place a throwing `getViewerPose` could be caught.
- The WebXR spec lets `getViewerPose` throw `InvalidStateError` only for a
  frame that is not active or not animating. Inside the frame's own callback
  that should not happen, so this is a robustness question, not a known fault.

## Suggested fix

- Read the pose in `onXRFrame` inside a `try`; on a throw, treat the frame as
  having no pose (`null`, the tracking-lost path) and log one warning per run
  of such frames.
- Needs a decision first: whether a throwing read should count as tracking
  lost for `updateTrackingState` too, or skip the frame entirely.
- A test would drive `onXRFrame` with a frame whose `getViewerPose` throws and
  assert the callbacks get `pose: null` and the loop goes on.
