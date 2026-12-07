# `burst-lab-burst.ts` (EXPERIMENTAL)

## Purpose

The pure part of the burst photo lab: turns camera grabs into burst frames,
collects the burst and runs the framework's experimental burst merge on it.

## Public API

- `cropGrab(grab, size)` - the centre square of `size` (clamped to the
  shorter edge) as an RGB float image, the intrinsics moved to the crop.
- `createBurstCollector(count)` - `add(frame)` is true exactly when the
  frame fills the burst; later frames are ignored. Throws `RangeError` for
  a count below two.
- `runLabMerge(frames, { scale, sceneDepthM = 2, now })` returns
  `{ single, merged, lines }`:
  - every frame is seeded by `transformFromPoses` relative to the first;
  - at 1x the sharpest half is merged, at 2x every frame (the synthetic
    sweep shows 2x needs them all);
  - `single` is the sharpest frame, bicubic-upscaled to the merge's size;
  - `lines` give the burst length, crop and readback time, the merged count
    and placement methods, and the merge time by stage.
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

- `burst-lab-burst.test.ts`: the crop and its intrinsics, the clamp, the
  collector, a noisy still burst merging closer to the scene than one
  frame, the summary lines with a fake clock, and the memory budget over
  the whole settings grid.
