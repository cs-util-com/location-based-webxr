# burst-robust-pipeline.ts (EXPERIMENTAL)

## Purpose

Part of the experimental burst photo merge: the 1x pipeline built to beat
the best single frame on noise without blurring its edges. The drizzle
pipeline (`burst-pipeline.ts`) stays for 2x super-resolution and as the
earlier merge the lab can still select.

## Public API

- `mergeBurstRobust(frames, options)` returns
  `{ image, reference, kept, sharpness, frames, quality, timingsMs }`.
  - `frames`: `{ image, seed? }[]` (`BurstFrame`), one or three channels,
    one size.
  - Options:
    - `keepFraction` (0, 1], default 1: the trimmed mean wants every frame.
    - `registration`: `pose-seeded` (default), `image-only` or
      `pose-only` (the pose seed, no image fit).
    - `rule`: `trimmed` (default) or `mean`; `trimFraction` [0, 0.5),
      default 0.25.
    - `tileFlow` (default true), `tileSize` (at least 16, default 64).
    - `sharpenAmount` (default 0.5, 0 for none), `sharpenSigma`
      (default 1): `DEFAULT_UNSHARP` of `burst-image.ts`, shared with
      `burst-denoise.ts`.
    - `noiseGate` grey levels (default 0, which disables it). A gate of
      1 kept the single frame on every phone burst: the frames come out
      of the camera's image processor already denoised and their noise
      reads about 0.8 to 0.9 grey levels on daylight bursts, while the
      merge at that noise still gave about half the noise, edges about
      16 % narrower and about +22 to 26 % Tenengrad over the best single
      frame (measured offline on two daylight bursts). The gate stays for
      a caller whose frames gain nothing from a merge. It is no guard
      against the merge's other failure: on a burst of a dark scene the
      merge lost about 15 % Tenengrad in the centre and showed ghosting,
      growing with the frame count (motion or misregistration, not
      noise), which is why the burst lab's default is the single-frame
      `denoiseSharpenSingle`.
    - `now`: the clock for the timings (default `performance.now`).
  - Result `frames`: per kept frame its `refToFrame` homography, the rigid
    `transform` read back from it, how it was placed (`reference`,
    `image`, `seed` or `none`), the exposure `gain` and `offset`, and the
    tiles of the flow measured.
  - `quality`: `gate` (`merged` or `skipped`), `noiseSingle`,
    `noiseMerged`, `noiseReduction` (single over merged: 2 means half the
    noise), `edgeWidthSingle`, `edgeWidthMerged`, `edgeWidthChange`
    (merged over single minus 1: negative is sharper), `edgePairs`,
    `edgesLost` (edges of the single frame the merge no longer has as one
    step), `edgeWidthChangeUnsharpened` (the same change for the merge
    before the unsharp mask, so the mask cannot hide a blurred merge;
    equal to `edgeWidthChange` when unsharpened, NaN when no edge pairs
    up), `edgePairsUnsharpened` (the edges that change rests on: the mask
    moves edges across the width and contrast limits, so it can differ
    from `edgePairs`), `sharpened`.
  - `timingsMs`: select, gate, register, flow, merge, sharpen, report and
    total.
  - `RangeError` for no frames, frames of different size or channel
    count, or an option out of range.

## How it works

1. Select: variance of the Laplacian per frame; the sharpest is the
   reference.
2. Gate: the reference's noise (`estimateNoiseSigma`). With a positive
   `noiseGate` and the noise below it (or not measured: NaN, a frame
   without a 16 px block), or with one frame kept, the result is the
   reference unchanged. `kept` and `frames` then hold the reference only.
   A gate of 0 never skips a burst of two or more frames.
3. Register: `fitHomography` on luma, seeded by the pose transform; gain
   and offset come with it. A frame without an image fit keeps its pose
   seed, and one with neither is left out.
4. Flow: `estimateTileFlow` per image-placed frame against one shared
   prepared reference.
5. Merge: in bands of 32 rows every frame is warped with lanczos3 through
   homography plus flow and the band merged by `mergeStack`; the
   reference band is copied, not resampled.
6. Sharpen: an unsharp mask, kept only when the sharpened noise on the
   reference's flat blocks stays at or below the single frame's.
7. Report: `compareQuality` of the result against the reference, both
   measured on the reference's flat blocks and edge sites (found once);
   when sharpened, the edge widths of the merge before the mask as well.

## Invariants & assumptions

- Pure and synchronous; on a phone it should run off the render loop.
- The result has the reference frame's geometry at 1x.
- Memory: the warped stack holds one band of every frame, not whole
  frames.
- Cost in Node for 8 frames of 768 x 768 RGB on a desktop under load
  from other jobs: 6.2 to 6.6 s (register 2.1-2.4 s, flow 0.8 s, merge
  2.8-2.9 s, sharpen 0.15 s, report 0.2 s, select and gate 0.2 s),
  against 1.4 s for the drizzle merge of 4 kept frames in the same run.
  Register and merge dominate; on a phone expect several times that.

## Tests

- `burst-robust-pipeline.test.ts` - on 8 frames of a synthetic disc
  scene moved by small rigid transforms (shift and roll): noise cut by
  more than 1.8 with the edge width within 5 %, no ghost of a square
  moving through the burst, the merge skipped below a gate the caller
  sets, that gate between bursts of 0.8 and 1.3 grey levels of noise, a
  burst at 0.8 grey levels merged by default, frames too small to
  measure their noise merged with the gate off, frames without an
  interior pixel (1 x 3) merged without throwing, the sharpened
  merge narrower than the single frame at no more noise (and a strong
  amount refused), the edge change before the mask reported with its own
  edge count, the tile flow applied in the warp (frames bent by a smooth
  local field no homography absorbs: edge width within 5 % with the
  flow, clearly wider without), stage timings summing to the total,
  colour frames, and the error cases.
