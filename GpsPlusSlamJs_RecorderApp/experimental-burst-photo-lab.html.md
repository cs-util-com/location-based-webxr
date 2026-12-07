# `experimental-burst-photo-lab.html` - EXPERIMENTAL burst photo lab

## Purpose

An on-phone lab page for the framework's EXPERIMENTAL burst photo merge
(`GpsPlusSlamJs_AppFramework/src/ar/experimental-burst-photo/`). It takes a
burst of camera frames in a WebXR AR session, merges them with the pose
seeds, and shows the sharpest single frame and the merge side by side, with
the time each stage took on the phone.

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
   - options over the merge's memory budget (160 MB of buffers) are
     disabled: 8 frames at 768 px and 2x, and 16 frames at 768 px.
2. Press **Start AR**, aim at fine detail (text, fabric, foliage) and hold
   still.
3. Press **Capture burst**. The page reads back that many camera images,
   ends AR and merges them.
4. The two pictures and three summary lines appear:
   - the burst length, the crop and the readback time per frame;
   - how many frames were merged, the reference frame, and how many were
     placed by the image, by the pose alone, or not at all;
   - the merge time on the phone, by stage.

Nothing is uploaded or stored.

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
  - `burst-lab-session.ts` (WebXR flow);
  - `burst-lab-page.ts` (DOM);
  - `burst-lab-burst.ts` (pure: crop, collect, merge, summary).
- A build entry in `config/vite.config.ts`.

## Invariants

- Element ids are the contract with `burst-lab-page.ts`, whose jsdom test
  reads this file.
- All CSS inline, no third-party host.

## Tests

- `src/experimental-burst-lab/*.test.ts` (unit, jsdom against this markup,
  session with fakes, isolation).
- No e2e: a WebXR AR session with camera access cannot run headless.
