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

## Invariants

- No DOM, no WebXR; everything is testable in node.
- The crop is copied out of the grab, so the readback buffer can be reused.

## Tests

- `burst-lab-burst.test.ts`: the crop and its intrinsics, the clamp, the
  collector, a noisy still burst merging closer to the scene than one
  frame, and the summary lines with a fake clock.
