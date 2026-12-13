# `experimental-burst-photo-lab.html` - EXPERIMENTAL burst photo lab

## Purpose

An on-phone lab page for the framework's EXPERIMENTAL burst photo methods
(`GpsPlusSlamJs_AppFramework/src/ar/experimental-burst-photo/`). It takes a
burst of camera frames in a WebXR AR session and, at 1x, denoises then
sharpens the sharpest single frame by default, or runs the robust merge
with the pose seeds when picked; at 2x it runs the drizzle merge. It shows
diagnostics on whether the burst had distinct frames and sub-pixel shift
diversity and on what the method did to noise and edges, lets the tester
flip in place between the sharpest single frame and the result at 1x, 2x
or 4x pixels, and exports the burst as a local ZIP for offline inspection.

It is **linked from nothing** and is reached by typing its URL.
`src/experimental-burst-lab/burst-lab-isolation.test.ts` asserts that.

## Where it is served

- Site build and branch previews: `/recorder/experimental-burst-photo-lab.html`.
- Dev server: `/experimental-burst-photo-lab.html`.

## On the phone

1. Android Chrome with ARCore. Open the page and pick the settings:
   - frames: 8 or 16;
   - crop: **Whole frame** (default: the whole WebXR camera image, about
     886 x 1920 on the test phones, not square), or the centre square of
     256, 512 or 768 px, faster to merge and save;
   - scale: 1x (denoise) or 2x (detail);
   - frame spacing: 0 (every new camera image), 50, 100 (default) or
     200 ms between kept frames. A burst of 16 at 100 ms spans about
     1.6 s. Spacing trades natural hand motion (which gives the sub-pixel
     shift diversity a 2x merge needs) against more motion blur and scene
     change.
   - method at 1x: **Denoise then sharpen (single frame)** (default:
     the sharpest frame through a bilateral filter with a range of 1.5
     grey levels, then the unsharp mask 0.5 at sigma 1) or **Robust
     merge** (homography and tile flow registration, lanczos3 warp, 25 %
     trimmed mean, the same unsharp mask when the noise allows it). Each
     capture runs the picked method and flips it against **Single**;
     comparing the two methods takes two captures (two bursts), or both
     run offline on one exported ZIP. On three phone bursts measured
     offline, two in daylight and one in a dark scene, the single frame
     passed on all three while the merge failed in the dark (ghosting
     and a softer centre), hence the default. 2x always runs drizzle, the only merge that adds pixels;
     at 1x drizzle was softer than the best single frame on every phone
     burst measured, so it is not offered there;
   - options over the lab's memory budget (300 MB at the burst's peak:
     the 8-bit burst plus the larger of the merge's buffers and Save's;
     provisional, not measured on a phone) are disabled, and a note
     under the settings names each one with the memory it would need:
     16 frames at 768 px and 2x, and whole frames with the robust merge
     or 2x. Whole frames at 1x with the single-frame denoise (the
     default) peak at about 204 MB for 8 frames and 259 MB for 16, and
     run. The budget is set to keep that default; one number that does
     so keeps every lower peak too, which re-enables 8 frames at 768 px
     and 2x (about 217 MB) and 16 frames at 768 px with the robust merge
     (about 219 MB). The budget counts whole frames at 886 x 1920; a camera image
     over about 1.97 MP (16 frames) or 2.5 MP (8 frames) is over it, and
     the burst stops at its first frame with an error naming the real
     size. A phone run settles the budget: a 16-frame whole-frame burst
     that records `readbackMs`, merges, and survives Save.
2. Press **Start AR**, aim at fine detail (text, fabric, foliage) and hold
   steady.
3. Press **Capture burst**. The page reads back that many distinct camera
   images (skipping duplicate camera images when XR runs faster than the
   camera stream, and skipping GPU readbacks during the spacing interval),
   ends AR and merges them.
4. The diagnostics and the 1:1 scrollable viewer appear:
   - burst length, time span, mean and max gap between kept frames,
     skipped duplicates, the frame size (`W x H px frames`) and the mean
     readback time per frame;
   - for a merge, how many frames were merged (placed with weight > 0)
     out of how many were selected, the reference frame, and how many
     were placed by the image, by the pose alone, or not at all; for the
     single-frame method instead the frame used and the filter's range
     and spatial sigma (the range a fixed 1.5 grey levels) and
     the unsharp mask, and no frame difference or shift spread line;
   - mean absolute luma difference of each placed frame to the reference,
     after its placement and exposure gain (min and max; near zero means
     the frames are copies; `no placed frame` when registration placed
     none); a robust frame is read through its fitted homography, without
     the tile flow;
   - spread of the registered sub-pixel shifts in x and y (near zero means
     the 2x merge cannot recover detail; `n/a` below two placed frames);
   - the noise line,
     `noise: single S grey levels, merge M (reduction Rx)`:
     - S is the single frame's noise: the standard deviation of luma
       (0-255) left after fitting a plane to each 16 x 16 block, the
       median over the flattest quarter of the blocks;
     - M is the merge's noise on the same blocks;
     - R = S / M: 2 means half the noise. For N frames of independent
       noise a plain mean gives about the square root of N, the trimmed
       mean a little less (2.6 instead of 2.8 for 8 frames); the phone's
       processed, correlated noise gives less;
     - a scene with no plain area has no flat block: the flattest blocks
       still hold texture, and both noise readings include it. R then
       mixes noise removal with texture loss, so a merge that blurs fine
       texture also reads as a reduction. Read R only on a scene with
       some plain surface, and check it against the edge line;
     - the reference is the sharpest frame by the variance of the
       Laplacian, which noise also raises, so it can be the noisiest
       frame of the burst. S is then above the burst's typical noise and
       R reads higher than against a typical frame;
   - the edge line,
     `10-90 % edge width: single A px, merge B px (+C %, N edges, K lost in the merge)`,
     followed by `; before the unsharp mask +D % (M edges)` when the mask
     was applied:
     - A is the median distance in px over which an edge of the single
       frame rises from 10 % to 90 % of its step, from a step model fitted
       across the strongest edges (5 parallel lines each);
     - B is the same at the same places in the merge, C = B / A - 1;
     - negative is sharper; a clearly positive C means the merge blurred,
       usually from misregistration. The unsharp mask narrows edges by
       about 15 % on synthetic scenes, so it can hide a merge that blurred:
       D is the same change measured on the merge before the mask, over
       the M edges measured there (the mask can move an edge across the
       width and contrast limits, so M can differ from N), and a good
       merge keeps D within a few %. D reads `n/a` when no edge pairs up
       before the mask;
     - K counts the edges measured in the single frame but not in the
       merge: a ghost doubles an edge, so no single step fits it. The
       width compares only the N edges measured in both, so a large K
       means the merge lost edges the width does not show;
     - `n/a (no edge measured in both images)` when no edge pairs up,
       with `, K lost in the merge` when the single frame had some;
     - the variance of the Laplacian is not used: it rises with noise and
       so reads a working denoise as a loss;
   - robust only: `unsharp mask applied` (or `not applied`, when
     sharpening would have left more noise than the single frame). The
     merge has no noise gate here, so it really runs when picked: the phone's frames come out of its
     image processor already denoised and read about 0.8 to 0.9 grey
     levels, and the merge still halves that noise;
   - the time on the phone, by stage (robust: select, gate, register,
     flow, merge, sharpen, report; denoise: select, denoise, sharpen,
     report; drizzle: select, register, drizzle, report, where report is
     the noise and edge measurement).
5. Use the toggle button to flip in place between **Merged** and **Single**
   (both pictures keep one size at every zoom), and **Zoom** (1x, 2x, 4x,
   nearest-neighbour `image-rendering: pixelated`) or browser pinch-zoom to
   inspect pixels. 1:1 means one image pixel per CSS pixel, not per device
   pixel.
6. Press **Save burst** to share or download the burst ZIP; Capture
   burst is disabled until the save is done, or has failed. Open: Save
   while an AR session runs (the share sheet over the immersive session)
   is not yet verified on a phone.

Nothing is uploaded. The ZIP goes only where the tester sends it, and
carries no GPS or location data (poses are in the AR session's `local`
reference frame).

## Export ZIP layout

Built with the framework's store-mode ZIP packer (`storage/pack-files-as-zip.ts`)
and handed to `storage/share-or-download.ts` as
`burst-lab-YYYY-MM-DD_HH-MM-SSutc.zip`:

- `burst.json`:
  - `build`: build stamp (`commitHash`, `appVersion`, `libraryVersion`,
    `frameworkVersion`, `buildTime`), or `null` when not injected;
  - `settings`: `{ frames, cropSize, scale, spacingMs, merge }`
    (`cropSize` is `'whole'` or the square's px);
  - `frameSize`: `{ width, height }` of every frame in px (one size per
    burst; a burst of mixed sizes is refused);
  - `reference`: 0-based index of the reference (sharpest) frame;
  - `merge`: the method that ran (`robust`, `denoise` or `drizzle`);
  - `timingsMs`: the merge time per stage in ms, ending in `total`;
  - `quality`: the numbers behind the noise and edge lines
    (`noiseSingle`, `noiseMerged`, `noiseReduction`, `edgeWidthSingle`,
    `edgeWidthMerged`, `edgeWidthChange`, `edgeWidthChangeUnsharpened`
    (the change before the unsharp mask), `edgePairs`,
    `edgePairsUnsharpened` (the edges that change rests on), `edgesLost`,
    `gate`, always `merged` in the lab, and `sharpened`; `null` where
    nothing could be measured);
  - `skippedDuplicates`: number of duplicate camera frames skipped;
  - `summary`: the summary lines shown on the page;
  - `frames`: array in capture order, each with `index`, `file`, `timeMs`,
    `readbackMs`, `pose` (`position`, `quaternion` in the AR `local` frame),
    `intrinsics` (`fx`, `fy`, `cx`, `cy` of that frame: of the uncropped
    image for a whole frame, moved with the square for a crop), `width`
    and `height`, `method`
    (`reference`, `image`, `seed`, `none` or `unselected`), `shift`
    (`{ dx, dy, rotationRad }`; for robust the rigid read-back of the
    fitted homography), `peak` (drizzle registration peak, `null` for
    robust), `gain` (the exposure gain the merge applied) and `offset`
    (robust fitted brightness offset, `null` for drizzle); the last four
    are `null` when unselected.
- `single.png`: sharpest single frame (bicubic-upscaled to the merge's
  size), lossless 8-bit RGB PNG.
- `merged.png`: merged burst result, lossless 8-bit RGB PNG.
- `frames/frame-00.png`, `frames/frame-01.png`, ...: every kept frame at
  its full size as a lossless 8-bit RGB PNG, named by 0-based index
  matching `burst.json`.

Store mode and stored DEFLATE blocks, so the ZIP is about the raw RGB
size: 16 whole frames of 886 x 1920 make a 92 MB ZIP. Each PNG is
encoded when the ZIP writer reaches it, and the ZIP is gathered in Blob
segments, so Save holds one PNG and the ZIP once (measured in Node: the
live memory grew by 107 to 108 MB over the burst and the result; not
measured on a phone).

## Limits (how WebXR bounds the gain)

- The camera image comes from WebXR's camera access, the only camera source
  while an AR session runs (`getUserMedia` would take the camera away from
  ARCore). It is the preview stream, about 886 x 1920 on the test phones,
  already processed (denoised, sharpened, compressed tone) by the image
  signal processor:
  - its noise is lower and spatially correlated, so averaging gains less
    than the synthetic sweep's white noise suggests;
  - the processor's sharpening and low-pass shape the detail above Nyquist
    that a 2x merge would recover.
- The source is the WebXR camera image (the camera-access texture as the
  AR session delivers it); the lab reads back the whole image every time
  and crops afterwards.
- The readback runs on the main thread inside the XR frame, so the burst
  runs at whatever rate the readback allows; its time is shown and
  recorded per frame. A whole frame of 886 x 1920 takes about 30 ms,
  extrapolated, not yet measured at that size: earlier phone
  measurements of the same readback gave a blit and readback median of
  6.1 ms at 439 x 1024 and 10.5 ms at 922 x 1024 and a flip of 1.6 and
  6.4 ms, which scales in pixels to about 19 + 11.5 ms. The first
  whole-frame export settles it (`readbackMs` per frame). At the default
  100 ms spacing that leaves room in the XR frame budget; at 0 ms spacing
  the burst runs at the readback rate.
- The burst is held as 8-bit RGBA (16 whole frames about 109 MB) until
  the next burst keeps its first frame; the memory budget counts it.
- The merge runs on the main thread once the AR session has ended, so the
  immersive teardown never waits behind it. The page then freezes for
  the whole merge: the robust merge of 8 frames at 768 px takes about
  6.5 s in Node on a desktop, so expect 20 to 30 s on a phone, and more
  for 16 frames. The default, the single-frame denoise of a whole frame,
  took about 2.4 s in Node on a desktop for 16 frames (0.3 s of it
  picking the sharpest), so expect several seconds on a phone. Moving
  the merge to a worker, and a multi-frame merge of whole frames, are
  follow-ups.
- The pose seed assumes a scene about 2 m away; parallax at other depths is
  left to the image registration.
- The drizzle merge refines only the shift from the image; roll comes
  from the poses. Its error costs more the larger the crop: in the synthetic sweep a 512 px merge
  gains at 1 mrad of seed roll error and loses at 2 mrad. Compare the 256,
  512 and 768 px crops on the phone. The robust merge fits a homography
  per frame, seeded by the poses, plus a residual flow on 64 px tiles.
- The robust merge's memory peak is not measured; the budget counts it
  with the drizzle model.
- See the findings doc in the framework's `docs/` for the synthetic numbers
  and where they reverse.

## Structure

- Markup and inline CSS here; `#bl-overlay` is the WebXR dom-overlay root,
  so the panel stays visible over the camera image.
- `src/experimental-burst-lab/`:
  - `burst-lab-main.ts` (entry: three.js renderer, camera readback);
  - `burst-lab-scene.ts` (the renderer's session start and cleanup);
  - `burst-lab-session.ts` (WebXR flow and export orchestration);
  - `burst-lab-page.ts` (DOM: settings, 1:1 viewer, zoom, toggle, Save);
  - `burst-lab-burst.ts` (pure: whole frame or crop, spacing, duplicate
    check, memory budget, merge, diagnostics);
  - `burst-lab-export.ts` (pure: lossless PNG encoder and ZIP builder).
- A build entry in `config/vite.config.ts`.

## Invariants

- Element ids are the contract with `burst-lab-page.ts`, whose jsdom test
  reads this file.
- Viewport meta omits `user-scalable=no` so the result can be zoomed.
- All CSS inline, no third-party host.

## Tests

- `src/experimental-burst-lab/*.test.ts` (unit, jsdom against this markup,
  session with fakes, export ZIP round-trip, isolation).
- No e2e: a WebXR AR session with camera access cannot run headless.
