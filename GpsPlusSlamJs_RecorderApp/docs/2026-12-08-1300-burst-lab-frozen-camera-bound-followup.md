# Burst lab frozen-camera bound in time - followup

Status: open. Filed 2026-12-08.

The burst lab capture (`src/experimental-burst-lab/burst-lab-session.ts`)
gives up after `MAX_MISSES` (60) frames without a new camera image. A
missing image (a null grab) is checked on every frame, so 60 frames fits
it. A repeated image is checked only on frames that pass the spacing gate,
so the time the same bound buys depends on the spacing the tester picks:

- At the default spacing of 100 ms, 61 gated frames are about 6 s of a
  frozen image.
- At a spacing of 0 ms, they are about 1 s at 60 Hz. A camera stall that
  long (relocalisation, a thermal hiccup, exposure re-locking) would end
  the burst with "the camera image is not changing", which loses the
  capture and gives the wrong cause.

Not reproduced on a phone; it rests on `DUPLICATE_LUMA_MAD = 0.5` (itself
provisional) and `MAX_MISSES = 60` together.

Improvements to weigh:

- Bound the repeated-image case in time: give up when the grab's
  `timeMs` is more than a few seconds past the last kept frame's
  `timeMs`, and keep the frame count for the missing-image case only.
- When the bound fires with two or more frames kept, merge what is in
  hand instead of dropping it, and say in the status that the burst
  ended early.

What closes it: both cases have a bound that reads the same at every
spacing, with a session test at a spacing of 0 ms, or the lab is removed
with the experiment.
