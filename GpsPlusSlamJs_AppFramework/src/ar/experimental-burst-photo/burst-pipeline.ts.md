# burst-pipeline.ts (EXPERIMENTAL)

## Purpose

Part of the experimental burst photo merge: the whole pipeline from a
burst of camera frames to one image. The experiment asks whether a burst
of WebXR camera frames, each with its pose, can give a better single photo
(less noise, less motion blur, maybe more detail) than the best frame
alone. The measured answer is in
`GpsPlusSlamJs_AppFramework/docs/2026-12-06-0711-experimental-burst-photo-merge-findings.md`.

## Public API

- `selectBurstFrames(sharpness, keepFraction)` returns
  `{ reference, kept }`: the sharpest frame and the sharpest
  `max(1, round(keepFraction * n))` frames, sharpest first; non-finite
  scores rank last; `RangeError` for an empty list or a `keepFraction`
  outside (0, 1] (NaN included), as `mergeBurst` refuses it.
- `mergeBurst(frames, options)` returns
  `{ image, reference, kept, sharpness, frames, timingsMs }`.
  - `frames`: `{ image, seed? }[]`, one or three channels, one size;
    `seed` maps the frame to a common frame (from `transformFromPoses`).
  - Options:
    - `scale` (integer 1..4, default 1), `pixfrac` (default 0.7),
      `keepFraction` (default 0.5).
    - `registration`: `pose-seeded` (default), `image-only` or `pose-only`.
    - `windowSize` (default 256, finite and at least 8), `sharpenAmount` (default 0),
      `exposureMatch` (default true).
    - `now`: the clock for the timings (default `performance.now`).
  - Result `frames`: per kept frame its `transform` to the reference, how
    it was placed (`reference`, `image`, `seed` or `none`), the
    correlation `peak` and the exposure `gain`.
  - `timingsMs`: select, register, merge, sharpen and total.

## How it works

1. Sharpness (variance of the Laplacian, `sharpnessScore` of
   `image-quality.ts`) on the luma of every frame; the sharpest is the
   reference, the sharpest share is kept. This is the motion-blur half:
   blurred frames are left out, never deblurred.
2. Each kept frame is registered against the reference on luma
   (`registerFrame`), seeded with the pose transform relative to the
   reference when both frames have one.
3. Exposure gains and the drizzle merge on all channels, holes filled from
   the bicubic upscale of the reference. A frame placed `none` (no peak,
   no seed) is left out at weight 0: at the identity it would lay a ghost
   over the result. A frame placed `seed` (weak peak, the pose seed kept)
   keeps full weight: a weak peak mostly means a low-contrast window,
   where a misplacement costs little, and it is one frame among the
   image-placed ones. `seed` means the image could not confirm the pose,
   not that the frame is good: a junk frame (a hand over the lens) that
   carries a seed merges at full weight and ghosts. Selection guards only
   against blurred or flat junk (a hand close to the lens is out of focus
   and ranks last on sharpness, so the default `keepFraction` 0.5 drops
   it); at `keepFraction` 1 it is merged, and a sharp frame of something
   else is merged at any `keepFraction`.
   A reduced weight for `seed` frames is not used because no sweep row
   measures what it would cost the good ones. The sweep's pose-only rows
   bound what a misplaced `seed` frame can cost.
   A blank or dim scene can put every frame below the peak threshold;
   the merge is then pose-only, and the lab page shows the placement
   counts beside the result.
4. Optional unsharp mask.

## Invariants & assumptions

- Pure and synchronous; on a phone it should run off the render loop.
- The result has the reference frame's geometry (scaled by `scale`).

## Tests

- `burst-pipeline.test.ts` - selection order, the refused keep fractions,
  more than 4 dB over the best
  single frame on 8 noisy frames, the sharp frame chosen as reference, the
  per-frame method of each registration mode, frames without a seed,
  injected-clock timings, channels and size, the error cases.
- `burst-sweep.test.ts` - the synthetic sweep behind
  `GpsPlusSlamJs_AppFramework/docs/2026-12-06-0711-experimental-burst-photo-merge-findings.md`.
