# burst-stack-merge.ts (EXPERIMENTAL)

## Purpose

Part of the experimental burst photo merge. The direct per-pixel merge
of frames already warped onto the reference grid at 1x (drizzle stays
for the 2x super-resolution mode). The default trimmed mean drops what
moves through the burst: a passer-by sits at a pixel in only a frame or
two, so a plain mean would smear it into a ghost.

## Public API

- `MergeRule` - `trimmed` (default) or `mean`.
- `StackSample` - `{ image, valid?, gain?, offset? }`: a frame on the
  reference grid, about `gain * scene + offset`, `valid` marking the
  samples that exist.
- `mergeStack(samples, { rule, trimFraction = 0.25 })` returns
  `{ image, count }`, `count` the samples averaged per pixel. Throws
  `RangeError` for no samples, more than 255, or samples of different
  size or channel count.

## How it works

- Each value is corrected to `(v - offset) / gain` (a gain that is not a
  positive finite number counts as 1).
- `trimmed`: the present samples are ranked by corrected Rec. 601 luma
  and `floor(trimFraction * n)` are dropped at each end, as in the scipy
  convention; the same frames are kept for every channel, so colours stay
  consistent. At least one sample is always kept.
- A pixel with no present sample is 0 with count 0.

## Invariants & assumptions

- Pure; allocates the output and two small per-call buffers.
- With 8 frames the trimmed mean averages 4 samples: it cuts Gaussian
  noise by a little less than the plain mean (measured 2.60x against
  2.83x on Gaussian noise; the ranking keeps the middle samples, which
  scatter less than 4 random ones would)
  and drops anything present in up to 2 frames.

## Tests

- `burst-stack-merge.test.ts` - a moving square leaves no ghost above
  4 sigma of the merged noise (the plain mean leaves more than 10 grey
  levels), noise reduction on a static scene, gain, offset and invalid
  samples, and the trim count on 7 samples.
- `burst-stack-merge.property.test.ts` - over random stacks of one to
  nine samples, with gains, offsets and invalid samples, for both rules:
  a pixel is counted exactly when a sample is present, and each merged
  value lies between the gain- and offset-corrected samples present.
