# Experimental burst photo merge: known gaps - followup

Smaller gaps in the experimental burst photo merge
([findings](2026-12-06-0711-experimental-burst-photo-merge-findings.md)).
None affects a sweep row; each line names the test that would show it.

Status: open. Filed 2026-12-06.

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
- Registration and the burst image helpers: no property spec, and they
  are where one earns the most (sign convention, wrap-around, the
  sub-pixel fit). Test: for a random texture and a random shift inside
  the window, both signs on both axes, `phaseCorrelate` returns the shift
  within half a pixel and `registerFrame` within 0.05 px.
- `unsharpMask` copies the whole merged image at its default amount 0,
  which doubles the peak of the largest buffer. Test: at amount 0 the
  pipeline returns the merged image itself, not a copy.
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
- Pose-seed sidecar: "correct for pure rotation (any depth)" reads as
  exact, but the seed is a depth-independent approximation (a yaw gives a
  perspective warp, which the seed's rigid 2D transform only
  approximates). Test: none (wording).
- Findings doc: the 2x verdict says drizzle beats bicubic "only in these
  cases", but the lens sigma 0 and 0.25 rows also beat it (+0.47 and
  +0.10 dB). Test: none (wording).
- `burst-transform.property.test.ts`: the four `fc.assert` calls run
  without a fixed seed, so a failure may not repeat. Test: each passes a
  fixed `seed`, as the other property tests do.
- `burst-sweep.test.ts`: one comment line next to the measured gap is 115
  characters long. Test: none (rewrap it to the file's width).

## Recorder lab page (`experimental-burst-photo-lab.html`, `src/experimental-burst-lab/`)

- The memory budget (160 MB of buffers) is measured in Node, not on a
  phone. Test: run the largest allowed settings (16 frames, 512 px, 2x
  and 8 frames, 768 px, 1x) on the test phones and record whether the tab
  survives.
- After a stop, the `idle` state enables Start before the old session has
  ended, so two sessions can briefly overlap. Test: a fake whose `end()`
  resolves late; a Start pressed before it resolves waits for it, or is
  disabled until then. The scene does not serialise starts either; it
  only ignores what a start older than the newest one does late (its
  session's end, its `setSession` resolving), and three.js keeps the XR
  session per `WebXRManager`, one per renderer, so two overlapping
  sessions on the lab's one renderer share it.
- The viewport sets `user-scalable=no`, so the result cannot be zoomed.
  Test: the page's viewport meta has no `user-scalable=no`. (Closed:
  dropped from `experimental-burst-photo-lab.html`, covered by
  `burst-lab-page.test.ts`.)
- The summary says "N merged" for the selected frames, including unplaced
  ones at weight 0. Test: a result with one `none` frame reports one fewer
  merged frame, or the label says selected. (Closed: `formatPlacementLine`
  in `burst-lab-burst.ts` reports placed frames as merged alongside the
  selected count, covered by `burst-lab-burst.test.ts`.)
- `encodeRgbaPng` uses uncompressed DEFLATE stored blocks inside a
  store-mode ZIP, so a 16-frame 768 px 2x export is roughly 42 MB. Test:
  compressing PNG scanlines (e.g. PNG Sub filter + `CompressionStream('deflate')`)
  shrinks a realistic burst export several-fold while keeping a lossless
  RGB round-trip.

What closes it: each line is fixed with its test, or the experiment is
removed.
