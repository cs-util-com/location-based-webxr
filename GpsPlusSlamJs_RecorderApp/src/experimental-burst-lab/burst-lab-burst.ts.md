# `burst-lab-burst.ts` (EXPERIMENTAL)

## Purpose

The pure part of the burst photo lab: turns grabs of the WebXR camera
image into burst frames (the whole image or its centre square, 8-bit
RGBA), collects the burst (skipping duplicate camera images and enforcing frame
spacing), runs one of the framework's experimental burst methods on it (at
1x the single-frame denoise then sharpen by default or the robust merge,
at 2x always the drizzle merge), and computes diagnostic summary lines.

## Public API

- `LabFrame` - one burst frame: `rgba` (8-bit, top-left), `pose`,
  `intrinsics`, `timeMs`, `readbackMs`. Frames stay 8-bit (4 bytes per
  pixel, 16 whole frames of 886 x 1920 hold about 109 MB); only a merge
  converts to float, and only what it needs.
- `frameOfGrab(grab, cropSize)` (`LabCropSize` is `'whole'` or a number) -
  `'whole'` keeps the grab's RGBA and the intrinsics of the uncropped
  image unchanged (no copy: the readback returns a fresh buffer per
  grab); a number cuts the centre square of that size (clamped to the
  shorter edge) into a new buffer and moves the principal point with it.
- `assertSameFrameSize(frames)` - throws `RangeError` unless every frame
  has one size. The message reads: `the burst frames differ in size:
W x H px and W2 x H2 px (was the phone turned during the burst?)`. The
  size of the WebXR camera image depends on the device and its
  orientation; the capture, the merge and the export all refuse a mixed
  burst.
- `isDuplicateFrame(prev, next)` - true when the two frames have one size
  and the mean absolute Rec. 601 luma difference of their RGBA bytes is
  at most `0.5` (0-255 scale). WebXR exposes no camera image timestamp, so
  the pixels are the only evidence. It costs about 7 ms per whole frame
  in Node on a desktop.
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
- `frameDifferenceStats(images, reference, placed)` (`images` the float
  frames the merge ran on) - mean absolute luma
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
- `runLabMerge(frames, { scale, merge = 'denoise', sceneDepthM = 2, skippedDuplicates = 0, now })`
  returns `{ single, merged, reference, method, frames, diagnostics, lines }`:
  - the robust and drizzle merges convert every frame to float RGB and
    seed it by `transformFromPoses` relative to the first; the denoise
    converts one frame at a time to luma to pick the sharpest (the
    framework's `sharpnessScore` and `selectBurstFrames`, so the same frame
    the framework would pick), then only that frame to float RGB for
    `denoiseSharpenSingle`. Its `select` stage includes this pick;
  - `method` is the method that ran: at 1x `merge` (`LabOneXMethod`)
    picks it, at 2x it is always `drizzle` (the only method that adds
    pixels);
    - `denoise` (`denoiseSharpenSingle`, the default): the sharpest
      frame (the same choice as the robust merge's reference), a
      bilateral filter with a fixed range sigma of 1.5 grey levels and a
      spatial sigma of 1 px, then
      the unsharp mask (0.5, sigma 1). Measured offline on three phone
      bursts, two in daylight and one in a dark scene, a single frame
      denoised this way passed in every image region of all three; see
      `burst-denoise.ts.md` for which value rests on which evidence;
    - `robust` (`mergeBurstRobust`, on request): every frame, homography
      and tile flow registration, lanczos3 warp, 25 % trimmed mean, and
      the unsharp mask (0.5, sigma 1) when the noise allows it. In
      daylight it gave about +22 to 26 % Tenengrad over the best single
      frame, edges about 16 % narrower and about half the noise; on the
      dark burst it failed (about -15 % Tenengrad in the centre, with
      ghosting that grew with the frame count: motion or
      misregistration, not noise), so it is no longer the default. The
      noise gate is off (`LAB_NOISE_GATE = 0`): phone frames come out of
      the image processor already denoised and read about 0.8 to 0.9
      grey levels in daylight, so a gate at 1 grey level skipped every
      merge; with the gate at 0 the merge really runs when picked;
    - `drizzle` (`mergeBurst`): every frame at 2x (the synthetic sweep
      shows 2x needs them all). It is no longer offered at 1x: there it
      was softer than the best single frame on every phone burst measured
      (about -11 to -16 % Tenengrad);
  - `single` is the reference frame, bicubic-upscaled to the merge's size;
  - `frames` records the placement outcome per input frame in capture
    order: `peak` is the drizzle registration peak (`null` for robust),
    `offset` the robust fitted brightness offset (`null` for drizzle),
    and an unselected frame has `null` in all of them. For `denoise` only
    the frame used is recorded, as `reference` with gain 1; every other
    frame is `unselected`;
  - `diagnostics.quality` is `compareQuality` on luma (single against
    merge): `noiseSingle`, `noiseMerged`, `noiseReduction`,
    `edgeWidthSingle`, `edgeWidthMerged`, `edgeWidthChange`, `edgePairs`,
    `edgesLost`, plus `edgeWidthChangeUnsharpened` and
    `edgePairsUnsharpened` (the change before the robust merge's unsharp
    mask and the edges it rests on; equal to `edgeWidthChange` and
    `edgePairs` when no mask ran and for drizzle);
    `diagnostics.gate` comes from the robust merge and is always `merged`
    in the lab (gate 0, every frame kept; the field stays for the export
    shape), and `merged` for the others, and `diagnostics.sharpened` says
    whether an unsharp mask ran (`true` for denoise, `false` for drizzle).
    For `denoise` the change before the mask is the bilateral filter's
    alone;
  - `diagnostics.stagesMs` is the time per stage in run order, ending in
    `total`: robust `select, gate, register, flow, merge, sharpen,
report`; denoise `select, denoise, sharpen, report`; drizzle `select,
register, drizzle, report` (the report is the quality comparison, timed
    by the lab);
  - `lines` give timing/gaps/duplicates (`1 duplicate skipped`, else
    `N duplicates skipped`)/crop/readback, then for a merge the placed vs
    selected counts and methods, frame luma MAD to reference and
    sub-pixel shift spread, or for `denoise` one line in their place
    (`single frame F denoised: bilateral, range sigma R grey levels,
spatial sigma 1 px; then unsharp mask 0.5, sigma 1 px`),
    the noise line (`noise: single S grey levels, merge M
(reduction Rx)`), the edge line (`10-90 % edge width: single A px,
merge B px (+C %, N edges, K lost in the merge)`, then `; before the
unsharp mask +D % (M edges)` when the mask ran (`n/a` for D without an
    edge), or `n/a (no edge measured in both
images)` with `, K lost in the merge` when K > 0), for robust whether
    the unsharp mask ran (`unsharp mask applied`, or `not applied` when it
    would have left more noise than the single frame), and the time by
    stage
    (`merge T ms on this device (robust: select ... ms, ...)`). A number
    the merge could not measure prints `n/a`.
  - the first line says the frame size (`W x H px frames`) and the mean
    readback time per frame;
  - Throws `RangeError` for fewer than two frames or frames of different
    sizes.
- `labPeakBytes({ frames, cropSize, scale, merge }, wholeFrame?)` - the
  peak bytes the lab holds for one burst, over width x height pixels per
  frame. A whole frame counts as `wholeFrame`, by default
  `LAB_NOMINAL_WHOLE_FRAME`, 886 x 1920, the WebXR camera image of the
  test phones in portrait. The real size is known only once the session
  runs, and the session passes it for the first frame. The peak is the
  8-bit burst plus the larger of the merge's buffers and Save's; the two
  never overlap, because Save starts after the merge has returned:
  - the 8-bit burst: 4 bytes per burst pixel (about 109 MB for 16 whole
    frames), live from its first frame until the next burst keeps its
    first frame;
  - the single-frame denoise (1x, `denoise`):
    `LAB_DENOISE_BYTES_PER_PIXEL` (88) per frame pixel, whatever the burst
    length: the selection luma 4, the reference in float RGB 12 and its
    luma 4, the bilateral guide 4 and output 12, the blur 12, the unsharp
    output 12, two report lumas 8, the bicubic single 12 and the two RGBA
    outputs 8. This is the sum of what it allocates, some of it garbage
    before the last buffer is made, so it bounds the peak from above.
    Measured in Node on 16 synthetic whole frames: the peak resident
    memory grew by 130 to 152 MB against the model's 150 MB;
  - the multi-frame merges (1x `robust`, and 2x, always drizzle): 16 per
    burst pixel (the float RGB frame and its luma) plus 52 per output
    pixel (the float64 sums, the weights, the bicubic fill and the
    output), all live at the end of the drizzle;
  - Save: the single and merged RGBA (4 bytes per output pixel each), the
    stored ZIP (about 3 bytes per pixel for every frame, the single and
    the merged, held once in Blob segments) and the one PNG being
    written. Measured in Node on 16 synthetic whole frames: Save grew the
    live memory by 107 to 108 MB over the burst and the result, about
    10 % over the model's 97 MB: the open segment (at most about 8 MB)
    and zip.js's reader slices are not counted. The gap moves no cap:
    within the page's settings Save is the smaller term wherever a peak
    comes near the budget (16 whole frames: the denoise holds 150 MB,
    Save 111 MB);
  - not counted: WebGL, three.js, the readback buffer and the page's
    canvases.
- `LAB_MERGE_BUDGET_BYTES` (300 MB) and `withinLabBudget(settings,
wholeFrame?)`.
  - The drizzle model was measured in Node, one process per cell over 8
    and 16 frames, 256, 512 and 768 px crops and 1x and 2x, twice: the
    peak resident memory grows by the merge's buffers plus 20 to 50 MB,
    from about 46 MB (8, 256, 1x) to 294 MB (16, 768, 2x).
  - Provisional, not measured on a phone. One phone run settles it: a
    16-frame whole-frame burst that records `readbackMs` in burst.json,
    merges, and survives Save without the tab being killed.
  - Its reason: whole frames are the lab's purpose, so it keeps the
    default, whole frames with the single-frame denoise at 1x: about
    204 MB at 8 frames and 259 MB at 16. It caps the robust merge of
    whole frames (361 MB at 8 frames, 633 MB at 16), 2x on whole frames
    (626 and 898 MB) and 16 frames at 768 px and 2x (311 MB). Any budget
    from 259 to 311 MB caps the same set.
  - One number that keeps 259 MB keeps every lower peak, so it also keeps
    two multi-frame settings on: 8 frames at 768 px and 2x (about 217 MB)
    and 16 frames at 768 px with the robust merge at 1x (about 219 MB). If the phone run shows that 16
    whole frames do not survive, the budget drops under 259 MB and the
    default and these two go with it.
  - At the real size, the denoise of 16 whole frames fits a camera image
    up to about 1.97 MP, and of 8 frames up to 2.5 MP; a larger one is
    refused at its first frame.
  - The robust 1x merge holds the same 16 bytes per burst pixel and no
    float64 sums; its peak is not measured, and the cap counts it with the
    drizzle model.

## Invariants

- No DOM, no WebXR; everything is testable in node.
- A square crop is copied out of the grab; a whole frame keeps the grab's
  buffer, which the readback allocates fresh for every grab.
- The burst is never held in float outside a merge. The denoise converts
  one frame to float RGB, its reference, and reuses it for the single.

## Tests

- `burst-lab-burst.test.ts`: the square crop as 8-bit RGBA and its
  intrinsics, the clamp, the whole non-square frame with its uncropped
  intrinsics,
  duplicate detection and its threshold boundary (a 0.5 luma MAD repeats,
  1 is new), the spacing filter and its argument checks, timing/gap stats,
  sub-pixel shift spread across integer boundaries, frame difference after
  the placement shift and the exposure gain, the copies case (three placed
  frames at zero difference) and the "no placed frame" lines, the
  brightness offset in the frame difference, the singular duplicate
  count, placed vs unplaced merged count, a noisy still burst merging
  closer to the scene than one frame, the denoised single frame as the
  1x default with range sigma 1.5, the robust merge when picked with its
  stage timings, the drizzle merge at 2x whatever the 1x choice,
  the denoise choice (the sharpest frame, less noise, narrower edges, its
  filter line and stage timings, no other frame placed), the noise
  reduction (luma noise within 15 % of the truth, reduction
  above 1.8 for 8 frames) and an edge width that does not widen on a
  synthetic square scene, before the unsharp mask too, with no edge lost
  in the merge, the unsharp mask line, a burst whose noise reads below
  one grey level merging every frame (the gate off), the per-frame gain
  and offset of a
  robust merge, the inverse gain recorded for a frame exposed 1.2x, the
  edge line printing `n/a` rather than `NaN %` for a change before the
  mask that has no edge, the denoise picking and giving the same frame
  and picture as the framework on the float burst, a whole non-square
  burst keeping its size at 1x and 2x, a burst of mixed frame sizes
  refused, the float RGB conversions counted by a pass-through spy (one
  for an 8-frame denoise, eight for the robust and drizzle merges), the
  memory budget over the whole settings grid (crops 256 to 768 px and
  whole, per method), the budget's band (every peak under the default
  whole-frame denoise stays on, including 8 frames at 768 px and 2x
  and 16 frames at 768 px with the robust merge, and 16 frames at 768 px and 2x is the next one over), the
  8-bit burst with the denoise's per-pixel model
  and with the drizzle model over width x height, Save as the peak when
  it outgrows the merge (64 frames), and a given whole-frame size in
  place of the nominal one.
