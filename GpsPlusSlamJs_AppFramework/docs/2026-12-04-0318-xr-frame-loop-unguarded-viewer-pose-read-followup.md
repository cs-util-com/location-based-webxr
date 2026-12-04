# XR frame loop: the one viewer pose read is not guarded - followup

Status: open. Filed 2026-12-04 from the review of the change that has the XR
frame loop read the viewer pose once per frame and hand it to every
`registerXrFrameUpdate` callback (`XrFrameContext.pose`).

## What is there

- `onXRFrame` (`src/ar/webxr-session.ts`) calls
  `frame.getViewerPose(referenceSpace)` with no `try`.
  - If that call throws, the whole frame throws before any frame callback or
    render runs.
  - Not a regression: the loop has read the pose this way since before the
    change. The relocalization feed, the revisit-correction feed and the sun
    check each had their own `try` around a second read, but that read came
    after the loop's own read, so those guards could never fire in the app.
    The change removed them with their second read.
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
