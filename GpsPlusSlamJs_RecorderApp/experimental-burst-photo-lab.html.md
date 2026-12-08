# `experimental-burst-photo-lab.html` - EXPERIMENTAL burst photo lab

## Purpose

An on-phone lab page for the framework's EXPERIMENTAL burst photo merge
(`GpsPlusSlamJs_AppFramework/src/ar/experimental-burst-photo/`). It takes a
burst of camera frames in a WebXR AR session, merges them with the pose
seeds, shows diagnostics on whether the burst had distinct frames and
sub-pixel shift diversity, lets the tester flip in place between the
sharpest single frame and the merge at 1x, 2x or 4x pixels, and exports the
burst as a local ZIP for offline inspection.

It is **linked from nothing** and is reached by typing its URL.
`src/experimental-burst-lab/burst-lab-isolation.test.ts` asserts that.

## Where it is served

- Site build and branch previews: `/recorder/experimental-burst-photo-lab.html`.
- Dev server: `/experimental-burst-photo-lab.html`.

## On the phone

1. Android Chrome with ARCore. Open the page and pick the settings:
   - frames: 8 or 16;
   - crop: the centre square merged, 256, 512 or 768 px;
   - scale: 1x (denoise) or 2x (detail);
   - frame spacing: 0 (every new camera image), 50, 100 (default) or
     200 ms between kept frames. A burst of 16 at 100 ms spans about
     1.6 s. Spacing trades natural hand motion (which gives the sub-pixel
     shift diversity a 2x merge needs) against more motion blur and scene
     change.
   - options over the merge's memory budget (160 MB of buffers) are
     disabled: 8 frames at 768 px and 2x, and 16 frames at 768 px.
2. Press **Start AR**, aim at fine detail (text, fabric, foliage) and hold
   steady.
3. Press **Capture burst**. The page reads back that many distinct camera
   images (skipping duplicate camera images when XR runs faster than the
   camera stream, and skipping GPU readbacks during the spacing interval),
   ends AR and merges them.
4. The diagnostics and the 1:1 scrollable viewer appear:
   - burst length, time span, mean and max gap between kept frames,
     skipped duplicates, crop size and readback time per frame;
   - how many frames were merged (placed with weight > 0) out of how many
     were selected, the reference frame, and how many were placed by the
     image, by the pose alone, or not at all;
   - mean absolute luma difference of each placed frame to the reference,
     after its placement and exposure gain (min and max; near zero means
     the frames are copies; `no placed frame` when registration placed
     none);
   - spread of the registered sub-pixel shifts in x and y (near zero means
     the 2x merge cannot recover detail; `n/a` below two placed frames);
   - variance-of-Laplacian sharpness of the single frame and the merge,
     and the gain as a percentage (noise raises it too, so a 1x denoise
     can read as a loss);
   - the merge time on the phone, by stage.
5. Use the toggle button to flip in place between **Merged** and **Single**
   at the same scroll position, and **Zoom** (1x, 2x, 4x,
   nearest-neighbour `image-rendering: pixelated`) or browser pinch-zoom to
   inspect pixels. 1:1 means one image pixel per CSS pixel, not per device
   pixel.
6. Press **Save burst** to share or download the burst ZIP. Open: Save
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
  - `settings`: `{ frames, cropSize, scale, spacingMs }`;
  - `reference`: 0-based index of the reference (sharpest) frame;
  - `skippedDuplicates`: number of duplicate camera frames skipped;
  - `summary`: the summary lines shown on the page;
  - `frames`: array in capture order, each with `index`, `file`, `timeMs`,
    `readbackMs`, `pose` (`position`, `quaternion` in the AR `local` frame),
    `intrinsics` (`fx`, `fy`, `cx`, `cy` of the crop), `method`
    (`reference`, `image`, `seed`, `none` or `unselected`), `shift`
    (`{ dx, dy, rotationRad }`), `peak` (registration peak) and `gain`
    (the exposure gain the merge applied); the last three are `null` when
    unselected.
- `single.png`: sharpest single frame (bicubic-upscaled to the merge's
  size), lossless 8-bit RGB PNG.
- `merged.png`: merged burst result, lossless 8-bit RGB PNG.
- `frames/frame-00.png`, `frames/frame-01.png`, ...: every kept crop frame
  as a lossless 8-bit RGB PNG, named by 0-based index matching `burst.json`.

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
- The readback runs on the main thread inside the XR frame, so the burst
  runs at whatever rate the readback allows; its time is shown.
- The merge runs on the main thread after AR ends; a worker is a follow-up.
- The pose seed assumes a scene about 2 m away; parallax at other depths is
  left to the image registration.
- The image refines only the shift; roll comes from the poses. Its error
  costs more the larger the crop: in the synthetic sweep a 512 px merge
  gains at 1 mrad of seed roll error and loses at 2 mrad. Compare the 256,
  512 and 768 px crops on the phone.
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
  - `burst-lab-burst.ts` (pure: crop, spacing, duplicate check, merge,
    diagnostics);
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
