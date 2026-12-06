# Experimental burst photo merge: review findings - followup

Status: open. Filed 2026-12-06.

Smaller findings from the review of the experimental burst photo merge
([findings](2026-12-06-0711-experimental-burst-photo-merge-findings.md)).
None affects a sweep row; each line names the test that would show it.

## Framework (`src/ar/experimental-burst-photo/`, `src/ar/fft2d.ts`)

- Drizzle property test: a NaN error on a covered pixel passes the
  tolerance check. Test: a covered pixel whose normalised value is NaN
  must fail the predicate in `burst-drizzle.property.test.ts`.
- SSIM: float32 local moments give a negative variance on near-flat
  images, so a non-identical pair can score above 1. Test: constant images
  of 254 and 253.96875 score below 1, identical images score 1.
- Pose seed: no property spec. Test: `burst-pose-seed.property.test.ts`,
  equal poses give the identity, and a quaternion sign flip changes
  nothing.
- FFT: no property spec. Test: `fft2d.property.test.ts`, a forward and
  inverse round trip on small rectangular power-of-two buffers.
- Phase correlation: the shift after refinement can leave the documented
  interval (-2, 2]. Test: 4 x 4 windows with rows `[0, 0, 80, 160]` and
  `[80, 160, 0, 0]` return a shift inside the interval.
- `exposureGain` reads channel 0 of the warped frame but averages every
  channel of the reference. Test: identical RGB frames of
  `[60, 120, 180]` give a gain of 1, or RGB input is refused.
- The default peak gate cannot be met at window size 8 (at most 21 bins).
  Test: identical textured frames at window 8 register as `image`.
- With `minPeak` 0, two flat images (no bins) register as `image`. Test:
  zero bins give `seed` or `none` at any `minPeak`.
- `placementError` counts frames that were not placed (`none`). Test: the
  image-only configuration with an unplaceable spread reports placement
  error over placed frames only.
- Registration sidecar: small seed roll error is stated as a property of
  the pose; it is an assumption the experiment has not measured on real
  bursts. Test: none (wording).

## Recorder lab page (`experimental-burst-photo-lab.html`, `src/experimental-burst-lab/`)

- The viewport sets `user-scalable=no`, so the result cannot be zoomed.
  Test: the page's viewport meta has no `user-scalable=no`.
- The summary says "N merged" for the selected frames, including unplaced
  ones at weight 0. Test: a result with one `none` frame reports one fewer
  merged frame, or the label says selected.

What closes it: each line is fixed with its test, or the experiment is
removed.
