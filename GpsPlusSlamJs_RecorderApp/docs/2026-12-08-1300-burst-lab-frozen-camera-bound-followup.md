# Burst lab frozen-camera bound in time - followup

Status: open for one item. Filed 2026-12-08; the time bound landed
2026-12-13.

## The bound (done)

The burst lab capture (`src/experimental-burst-lab/burst-lab-session.ts`)
used to give up after 60 frames in a row without a new camera image,
counting a missing image (a null grab) and a repeated one alike. The
repeated-image bound was shorter than it looked: the spacing gate compares
against the last kept frame, and a duplicate is never kept, so once the
spacing had passed every XR frame repeated the check:

- At any spacing, the bound was the spacing plus 61 XR frames: about 1-2 s
  at 30-60 Hz, not several seconds at the default 100 ms.
- A camera stall that long (relocalisation, a thermal hiccup, exposure
  re-locking), or a very still scene under strong temporal noise reduction
  (a luma MAD within 0.5 for 61 frames), ended the burst with "the camera
  image is not changing".

Now a repeated image ends the capture only when no frame was kept for
3 s plus the spacing (`CAMERA_STALL_MS`), measured from the last kept
frame's `timeMs`. A frame without a camera image (no viewer pose while
tracking is lost, or no camera access) ends it only when no frame had an
image for 3 s plus the spacing, so a 1-2 s loss of tracking keeps the
burst. Session tests cover a shorter stall, a longer one and a kept frame
that restarts the bound, and the same for missing images, at spacings of
0 and 100 ms. Not reproduced on a phone: the 3 s and `DUPLICATE_LUMA_MAD = 0.5`
are both provisional.

## Merge what is in hand (open)

When the bound fires with two or more frames kept, merge them instead of
dropping them, and say in the status that the burst ended early.

What closes it: a session test where a burst that stalls after two kept
frames shows a merged result and the early-end status, or the lab is
removed with the experiment.
