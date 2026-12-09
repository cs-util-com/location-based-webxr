# `burst-lab-burst.ts` (EXPERIMENTAL)

## Purpose

The pure part of the burst photo lab: turns camera grabs into burst frames,
collects the burst (skipping duplicate camera images and enforcing frame
spacing), runs one of the framework's experimental burst merges on it (the
robust merge at 1x by default, the drizzle merge on request and always at
2x), and computes diagnostic summary lines.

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
  applying its placement transform, exposure gain and brightness offset
  (`reference = gain * (frame - offset)`, offset 0 when absent; in-bounds
  pixels only), min and max. Near zero means the burst holds copies.
  - For the robust merge the frame is read through its fitted homography
    (`refToFrame`), so perspective and scale do not raise the difference;
    the tile flow's local correction is not applied, so local motion
    still shows.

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
- `formatEdgeLine(quality, sharpened)` - formats the edge line described
  under `lines` below; a change that could not be measured prints `n/a`.
- `formatPlacementLine(methods, scale, reference)` - formats the placement
  summary line counting only placed frames (`method !== 'none'`, weight > 0)
  as merged alongside the selected count.
- `runLabMerge(frames, { scale, merge = 'robust', sceneDepthM = 2, skippedDuplicates = 0, now })`
  returns `{ single, merged, reference, method, frames, diagnostics, lines }`:
  - every frame is seeded by `transformFromPoses` relative to the first;
  - `method` is the merge that ran: at 1x `merge` picks it, at 2x it is
    always `drizzle` (the robust merge has no 2x);
    - `robust` (`mergeBurstRobust`): every frame, homography and tile
      flow registration, lanczos3 warp, 25 % trimmed mean, a noise gate
      at 1 grey level and the unsharp mask when the noise allows it;
    - `drizzle` (`mergeBurst`): at 1x the sharpest half, at 2x every frame
      (the synthetic sweep shows 2x needs them all);
  - `single` is the reference frame, bicubic-upscaled to the merge's size;
  - `frames` records the placement outcome per input frame in capture
    order: `peak` is the drizzle registration peak (`null` for robust),
    `offset` the robust fitted brightness offset (`null` for drizzle),
    and an unselected frame has `null` in all of them;
  - `diagnostics.quality` is `compareQuality` on luma (single against
    merge): `noiseSingle`, `noiseMerged`, `noiseReduction`,
    `edgeWidthSingle`, `edgeWidthMerged`, `edgeWidthChange`, `edgePairs`,
    `edgesLost`, plus `edgeWidthChangeUnsharpened` and
    `edgePairsUnsharpened` (the change before the robust merge's unsharp
    mask and the edges it rests on; equal to `edgeWidthChange` and
    `edgePairs` when no mask ran and for drizzle);
    `diagnostics.gate` (`merged` or `skipped`) and `diagnostics.sharpened`
    come from the robust merge (`merged` and `false` for drizzle);
  - `diagnostics.stagesMs` is the time per stage in run order, ending in
    `total`: robust `select, gate, register, flow, merge, sharpen,
report`; drizzle `select, register, drizzle, report` (the report is
    the quality comparison, timed by the lab);
  - `lines` give timing/gaps/duplicates (`1 duplicate skipped`, else
    `N duplicates skipped`)/crop/readback, placed vs selected
    counts and methods, frame luma MAD to reference, sub-pixel shift
    spread, the noise line (`noise: single S grey levels, merge M
(reduction Rx)`), the edge line (`10-90 % edge width: single A px,
merge B px (+C %, N edges, K lost in the merge)`, then `; before the
unsharp mask +D % (M edges)` when the mask ran (`n/a` for D without an
    edge), or `n/a (no edge measured in both
images)` with `, K lost in the merge` when K > 0), for robust the
    noise gate and unsharp mask line, and the merge time by stage
    (`merge T ms on this device (robust: select ... ms, ...)`). A number
    the merge could not measure prints `n/a`.
  - Throws `RangeError` for fewer than two frames.
- `labMergeBytes({ frames, cropSize, scale })` - the buffer bytes the
  drizzle merge holds at its peak, the end of the drizzle: 16 per burst pixel (the float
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
  - The robust 1x merge holds the same 16 bytes per burst pixel and no
    float64 sums; its peak is not measured, and the cap counts it with the
    drizzle model.

## Invariants

- No DOM, no WebXR; everything is testable in node.
- The crop is copied out of the grab, so the readback buffer can be reused.

## Tests

- `burst-lab-burst.test.ts`: the crop and its intrinsics, the clamp,
  duplicate detection and its threshold boundary (a 0.5 luma MAD repeats,
  1 is new), the spacing filter and its argument checks, timing/gap stats,
  sub-pixel shift spread across integer boundaries, frame difference after
  the placement shift and the exposure gain, the copies case (three placed
  frames at zero difference) and the "no placed frame" lines, the
  brightness offset in the frame difference, the singular duplicate
  count, placed vs unplaced merged count, a noisy still burst merging
  closer to the scene than one frame, the robust merge as the 1x default
  with its stage timings, the drizzle merge selectable at 1x and used at
  2x, the noise reduction (luma noise within 15 % of the truth, reduction
  above 1.8 for 8 frames) and an edge width that does not widen on a
  synthetic square scene, before the unsharp mask too, with no edge lost
  in the merge, the noise gate line, the per-frame gain and offset of a
  robust merge, the inverse gain recorded for a frame exposed 1.2x, the
  edge line printing `n/a` rather than `NaN %` for a change before the
  mask that has no edge, and
  the memory budget over the whole settings grid.
