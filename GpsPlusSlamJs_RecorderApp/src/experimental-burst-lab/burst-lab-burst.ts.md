# `burst-lab-burst.ts` (EXPERIMENTAL)

## Purpose

The pure part of the burst photo lab: turns camera grabs into burst frames,
collects the burst (skipping duplicate camera images and enforcing frame
spacing), runs the framework's experimental burst merge on it, and computes
diagnostic summary lines.

## Public API

- `cropGrab(grab, size)` - the centre square of `size` (clamped to the
  shorter edge) as an RGB float image, the intrinsics moved to the crop,
  carrying `timeMs` and `readbackMs`.
- `isDuplicateFrame(prev, next)` - true when the mean absolute luma
  difference of the two crops is at most `0.5` (0-255 scale). The luma is
  Rec. 601 for three or more channels and channel 0 below three, as in
  `luminance`. WebXR exposes no camera image timestamp, so the pixels are
  the only evidence.
  - The threshold is provisional, not measured on a phone: a repeated GPU
    readback differs by 0, and a new camera frame is assumed to differ by
    sensor noise of about 1 luma level or more. What settles it: the
    consecutive-frame luma MAD of a still scene with the phone on a
    tripod, per test phone; the threshold must sit well below the
    smallest of those.
- `createBurstCollector(count, { spacingMs = 0 })` - collects `count`
  distinct frames (at least two):
  - `readyFor(timeMs)` is true when the burst is not full and either no
    frame is kept yet, `spacingMs === 0`, or `timeMs - last.timeMs >= spacingMs`;
    the session calls it before GPU readback to avoid redundant grabs.
  - `add(frame)` ignores frames before `spacingMs`, skips duplicates and
    increments `skippedDuplicates` without advancing the spacing anchor,
    and returns true exactly when the frame fills the burst.
  - Throws `RangeError` for a count below two or a negative/non-finite
    `spacingMs`.
  - Spacing trades natural hand motion (which gives the sub-pixel shift
    diversity a 2x merge needs; 16 frames at 100 ms spans about 1.6 s)
    against more motion blur and scene change.
- `burstTimingStats(frames, skippedDuplicates)` - burst span, mean and
  largest inter-frame gap, and skipped duplicate count.
- `frameDifferenceStats(frames, reference, placed)` - mean absolute luma
  difference of each placed non-reference frame to the reference after
  applying its placement transform and exposure gain (in-bounds pixels
  only), min and max. Near zero means the burst holds copies.
- `formatFrameDiffLine(diff)` and `formatShiftSpreadLine(spread, placedCount)` -
  format those two diagnostics. With no placed non-reference frame the
  first prints `no placed frame`, and with fewer than two placed frames
  the second prints `n/a (fewer than 2 placed frames)`, so neither case
  reads like identical copies (`0.00`).
- `subpixelShiftSpread(transforms)` - spread of the fractional parts of
  `dx` and `dy`, measured as the smallest covering arc on `[0, 1)` so
  shifts across an integer boundary (`-0.01` and `+0.01`) report a small
  spread rather than `0.98`. Near zero means a 2x merge cannot recover
  sub-pixel detail.
- `sharpnessComparison(single, merged)` - variance-of-Laplacian sharpness
  (the same measure frame selection uses) of the upscaled single frame and
  the merge, plus percentage gain (`0` when the single frame's sharpness
  is `0`).
  - Noise raises the variance of the Laplacian too, so a 1x denoise that
    works can read as a sharpness loss: compare the pictures, not only the
    number.
- `formatPlacementLine(methods, scale, reference)` - formats the placement
  summary line counting only placed frames (`method !== 'none'`, weight > 0)
  as merged alongside the selected count.
- `runLabMerge(frames, { scale, sceneDepthM = 2, skippedDuplicates = 0, now })`
  returns `{ single, merged, reference, frames, diagnostics, lines }`:
  - every frame is seeded by `transformFromPoses` relative to the first;
  - at 1x the sharpest half is merged, at 2x every frame (the synthetic
    sweep shows 2x needs them all);
  - `single` is the sharpest frame, bicubic-upscaled to the merge's size;
  - `frames` records the placement outcome per input frame in capture order;
  - `lines` give timing/gaps/duplicates (`1 duplicate skipped`, else
    `N duplicates skipped`)/crop/readback, placed vs selected
    counts and methods, frame luma MAD to reference, sub-pixel shift spread,
    sharpness comparison, and merge time by stage.
  - Throws `RangeError` for fewer than two frames.
- `labMergeBytes({ frames, cropSize, scale })` - the buffer bytes the merge
  holds at its peak, the end of the drizzle: 16 per burst pixel (the float
  RGB frame and its luma) plus 52 per output pixel (the float64 sums, the
  weights, the bicubic fill and the output).
- `LAB_MERGE_BUDGET_BYTES` (160 MB) and `withinLabBudget(settings)`.
  - Measured in Node, one process per cell over 8 and 16 frames, 256, 512
    and 768 px crops and 1x and 2x, twice: the peak resident memory grows
    by the model plus 20 to 50 MB, from about 46 MB (8, 256, 1x) to
    294 MB (16, 768, 2x).
  - The budget is about half of that 300 MB, which risks the tab on a
    phone, and leaves room for WebGL, three.js and the readback. It caps
    8 frames at 768 px and 2x (198 MB) and 16 frames at 768 px (182 and
    274 MB); any budget from 122 to 181 MB caps the same three.
  - Provisional: not measured on a phone.

## Invariants

- No DOM, no WebXR; everything is testable in node.
- The crop is copied out of the grab, so the readback buffer can be reused.

## Tests

- `burst-lab-burst.test.ts`: the crop and its intrinsics, the clamp,
  duplicate detection and its threshold boundary (a 0.5 luma MAD repeats,
  1 is new), the spacing filter and its argument checks, timing/gap stats,
  sub-pixel shift spread across integer boundaries, frame difference after
  the placement shift and the exposure gain, the copies case (three placed
  frames at zero difference) and the "no placed frame" lines, sharpness
  comparison including a zero-sharpness single frame, the singular
  duplicate count, placed vs unplaced merged count, a noisy still burst merging closer to the scene
  than one frame, and the memory budget over the whole settings grid.
