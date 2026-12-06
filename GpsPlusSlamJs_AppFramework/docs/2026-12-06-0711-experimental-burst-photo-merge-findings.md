# Experimental burst photo merge: synthetic findings

Status: EXPERIMENTAL. This is the measured half of
`2026-12-06-0637-experimental-burst-photo-merge-plan.md`. The phone half
(the lab page `GpsPlusSlamJs_RecorderApp/experimental-burst-photo-lab.html`)
gives the time a merge takes on a real phone.

## The question

Can a burst of WebXR camera frames, each with its pose, give a better single
photo than the best frame alone? This means less noise, no motion blur, and
maybe detail beyond one frame. The use is the best single photo and, later,
splat capture. Feature matching is not the use.

## How it was measured

- All fixtures are synthetic: a seeded scene of disks and thin bars over a
  smooth background. It holds detail above the frame's Nyquist limit.
  `burst-synthetic.ts` renders it as a small camera would:
  - lens blur (Gaussian, `opticalSigma` in frame pixels);
  - pixel-area integration (4 x 4 samples);
  - motion blur along a line;
  - Gaussian noise and 8-bit quantisation;
  - one known transform per frame: hand shake as a shift spread uniformly
    over `spreadPx`, plus up to 0.002 rad of roll.
- The truth is the same camera without motion blur or noise, at 1x and at
  2x. It is rendered in the geometry of the frame the merge picks as its
  reference.
- The pose seed is the true transform plus Gaussian error: `poseErrorPx` in
  shift and, unless `seedRollErrorRad` sets it apart, `0.001 * poseErrorPx`
  rad in roll.
- Each frame draws its motion blur length uniformly between 0 and `blurPx`.
- Frames are 96 x 96 pixels, except the size rows (256 and 512 px square).
  Each point is the mean of three seeds.
- Placement error is the RMS over the merged frames at two places: the
  image centre, which roll does not move and so cannot show a roll error,
  and the four image corners, where roll error shows in full.
- PSNR and SSIM are taken against the truth, with 8 pixels at 1x (16 at 2x)
  left out at every edge.
- The scores compared:
  - `first`: frame 0, a plain single shot.
  - `single`: the sharpest frame, which is selection alone.
  - `merge 1x`: the merged burst at the frame's own resolution.
  - `bicubic 2x`: the sharpest frame upscaled.
  - `drizzle 2x`: the merge at twice the resolution.
- Baseline: 8 frames, spread 2 px, blur up to 1 px, noise sigma 3, pose
  error 1 px, lens sigma 0.5 px, keep the sharpest half, pose-seeded
  registration, pixfrac 0.7, no sharpening.
- Reproduce with
  `SWEEP=1 SWEEP_OUT=<file> pnpm run test:unit src/ar/experimental-burst-photo/burst-sweep.test.ts`
  (about 21 minutes on one desktop run). The fast form of that test
  checks the verdicts below on every run; for the roll verdict it checks
  the loss at one point (128 px at 8 mrad, about 0.9 px of corner error),
  not where the reversal lies.

## Verdicts

- **Noise: yes, when there is noise to remove.** At the baseline the 1x
  merge gains 2.9 dB PSNR over the sharpest frame (SSIM 0.960 to 0.989).
  The gain grows with the noise: 5.3 dB at sigma 5 and 7.1 dB at sigma 10.
  It turns into a loss between sigma 1.5 (-1.6 dB) and sigma 2 (+0.8 dB),
  about 1.85 by interpolation; without noise the merge loses 13.8 dB.
- **Motion blur: selection does the work, and it is cheap.** With blur up
  to 4 px, frame 0 scores 36.3 dB and the sharpest frame 38.5 dB, so
  selection alone gains 2.2 dB. The merge adds 1.4 dB on top.
- **Detail beyond one frame (2x): only with many frames, and small.** The
  2x merge beats the bicubic upscale only in these cases:
  - with 16 frames (+0.9 dB, SSIM 0.952 to 0.978);
  - with all 8 frames kept (+0.9 dB);
  - with no motion blur (+1.0 dB);
  - with noise sigma 5 or more (+0.8 to +2.9 dB).

  With 4 kept frames it loses 1.3 dB PSNR, although its SSIM is still a
  little higher (0.951 to 0.962).

- **Registration must come from the image; the pose is only the seed, and
  its roll error limits the merge at real frame sizes.**
  - Pose-only placement loses already at 0.1 px of pose error (-0.8 dB
    against the single frame), -6.2 dB at 0.25 px and -10.8 dB at 0.5 px.
  - Pose-seeded and image-only registration place frames to 0.01 to
    0.03 px RMS at the image centre.
  - The image refines only the shift; roll is taken from the seed. Roll
    error moves a pixel in proportion to its distance from the centre, so
    its cost grows with the frame size. At 96 px it is small (+3.4 dB
    without roll error, +2.0 dB at 2 mrad). At 512 px the gain falls from
    +3.3 dB without roll error to +1.4 dB at 1 mrad and -1.5 dB at 2 mrad.
  - So the pose-seeded verdict holds for small crops, or for a seed roll
    error below about 1 mrad at 512 px; it is provisional until the
    relative roll error of real ARCore poses is measured.
  - Within half the correlation window, image-only is as good as
    pose-seeded. The seed matters for larger shifts (the
    `registerFrame` unit tests) and for scenes with repeated patterns.
- **Sharpening the result costs PSNR**: -3.7 dB at amount 0.5 and -9.5 dB
  at amount 1. The truth keeps the lens blur, so an unsharp mask adds
  overshoot rather than detail. It stays an option for the eye, off by
  default.

## Where a plausible value reverses the conclusion

- **Noise sigma below about 1.85 (8-bit levels, interpolated between the
  measured 1.5 and 2): the 1x merge loses.**
  - Cause: drizzle resamples each frame by its sub-pixel offset, which
    softens the image a little. With nothing to average away, that softening
    is the whole effect.
  - Plausible on a phone: in good light the image signal processor already
    denoises the stream well. So the burst pays in dim light, where the
    single frame is noisy, not in daylight.
- **A sharp lens (sigma 0.25 px or less) also reverses the 1x merge:**
  -0.4 dB at 0.25 px, -2.6 dB at 0 px.
  - The same resampling softens detail that the lens did not blur.
  - Plausible for a frame read at the sensor's native pitch. The WebXR
    camera image is a processed stream (see the plan), so 0.5 to 0.8 px is
    the more likely range, and there the merge gains 2.9 to 4.9 dB.
- **Frame size times seed roll error: the axis that decides the
  pose-seeded verdict.**
  - Roll is taken from the seed and never refined, and moves a pixel by
    roll times its distance from the centre. The loss follows the corner
    error that product gives, whatever the frame size:
    - 256 px at 2 mrad: 0.44 px RMS at the corners, still +0.8 dB;
    - 512 px at 1 mrad: 0.39 px, +1.4 dB;
    - 512 px at 2 mrad: 0.79 px, -1.5 dB.
  - The merge reverses near 0.5 to 0.6 px of corner error (interpolated).
    That figure holds at the baseline: noise sigma 3, 8 frames, the
    sharpest half kept, lens sigma 0.5 px. For a burst crop that is about
    1.5 mrad of seed roll error at 512 px
    and about 1 mrad at 768 px (corner radius 543 px). At the full
    886 x 1920 frame (corner radius about 1057 px) it is about 0.5 mrad.
  - Noise moves the reversal: the more noise the merge removes, the more
    corner error it can pay for. At 512 px, 1x merge against the single
    frame:
    - noise sigma 2: +0.8 dB at 0 mrad, -1.4 dB at 1 mrad (0.39 px),
      -4.6 dB at 2 mrad (0.79 px); it reverses below 1 mrad, near
      0.15 px of corner error (interpolated).
    - noise sigma 3 (baseline): +3.3, +1.4 and -1.5 dB.
    - noise sigma 5: +5.6 dB at 0 mrad, +5.0 dB at 1 mrad (0.26 px),
      +3.2 dB at 2 mrad (0.52 px); no reversal within 2 mrad.
    - The sigma 2 and sigma 3 rows share one draw sequence (noise draws
      the same random numbers at any sigma above 0), so their corner
      errors are equal and the dB gap between them is the noise alone.
    - Noise also changes which frames the merge keeps: selection ranks by
      sharpness, so the sigma 5 rows average a different half of the
      burst and report smaller corner errors for the same roll error.
    - A cleaner sensor or a brighter scene makes the merge a loss at a
      smaller roll error than the baseline says.
  - 8 mrad of roll moves the corners by about 0.5 px at 96 px, about
    4.3 px at a 768 px crop and about 8.5 px at the full-frame corner.
  - The relative roll error of ARCore poses between frames 33 ms apart is
    not measured here. The 1x merge of a 512 or 768 px crop is a gain only
    if it stays below about 1 mrad; refining roll from the image removes
    the limit (see the follow-ups).
- **Pose error.**
  - In pose-only mode the merge already loses at 0.1 px of pose error
    (-0.8 dB); the threshold lies below 0.1 px and is not measured further.
  - Pose-seeded registration at 96 px holds the gain to 2 px of seed error
    (+2.0 dB) and reverses at 8 px (-2.6 dB). The cause is the roll coupled
    to it (8 mrad), not the shift: the centre error stays at 0.08 px.
- **Burst size at 2x.** 8 frames with half kept (4) lose to bicubic. Below
  about 8 merged frames, drizzle at 2x leaves uneven coverage. Keep every
  frame that is not blurred for 2x, and the sharpest half for 1x:
  - at 1x: keeping all 8 gains 1.9 dB, keeping the sharpest 4 gains 2.9 dB;
  - at 2x: keeping all 8 is +0.9 dB over bicubic, keeping 4 is -1.3 dB.
- **Shift spread.**
  - With no shift at all the 1x merge gains the most (+5.5 dB), because it
    needs no resampling.
  - The 2x merge needs a spread: -4.7 dB at 0 px, -0.3 dB at 8 px. Without
    sub-pixel diversity there is nothing to interleave.

## How WebXR bounds the gain

- **Resolution.** The only camera image in a Chrome Android WebXR session
  is the raw camera image, about 886 x 1920 for a portrait screen. It is
  cropped to the screen and already processed by the image signal
  processor. `getUserMedia` during the session would compete for the
  camera.
- **Detail is low-passed.** The processed stream is low-passed, which
  matches the 0.5 to 0.8 px lens range above. There the 2x merge gains
  little (-1.3 to -0.4 dB at 4 kept frames). The super-resolution half is
  therefore marginal on this input.
- **Noise is denoised and correlated.** Correlated noise does not average
  away as fast as the white noise of this sweep. The real gain at a given
  noise level is likely lower than measured here.
- **Frame rate and exposure.** At 30 fps a 16-frame burst takes about
  0.5 s, long enough for hand shake to give the spread drizzle needs. The
  exposure (up to 33 ms) sets the motion blur that selection removes.
- **Readback.** Each frame costs one GPU readback of about 6.8 MB at full
  size. The lab page reads every frame of the burst during the session and
  merges after it ends.
- **Not modelled here:**
  - rolling shutter, which skews frames differently under motion;
  - parallax from a phone that moves in front of a near scene;
  - moving objects;
  - exposure and white-balance changes inside the burst (gain matching
    covers only the mean).

  Each of these makes registration worse than in this sweep.

## The numbers (PSNR in dB, mean of three seeds)

Each line gives first / single / merge 1x, then bicubic 2x / drizzle 2x,
then SSIM single / merge 1x / bicubic 2x / drizzle 2x, then the RMS
registration error.

- Baseline: 38.58 / 38.54 / 41.49; 37.78 / 36.46; SSIM 0.960 / 0.989 /
  0.951 / 0.962; 0.028 px at the centre, 0.133 px at the corners.
- Burst size (frames, keeping half):
  - 2: 38.58 / 38.57 / 38.57; 37.70 / 32.21; SSIM 0.960 / 0.960 / 0.951 /
    0.893.
  - 4: 38.58 / 38.51 / 40.59; 37.70 / 34.85; SSIM 0.959 / 0.981 / 0.951 /
    0.940.
  - 8: as the baseline.
  - 16: 38.58 / 38.54 / 42.22; 37.81 / 38.75; SSIM 0.960 / 0.993 / 0.952 /
    0.978.
- Shift spread (px):
  - 0: 38.57 / 38.54 / 44.02; 37.74 / 33.08; SSIM merge 0.989, drizzle
    0.936.
  - 0.5: 38.57 / 38.56 / 42.36; 37.76 / 34.89.
  - 8: 38.57 / 38.48 / 41.66; 37.69 / 37.44; SSIM drizzle 0.966.
- Motion blur, longest (px):
  - 0: 38.61 / 38.51 / 40.94; 37.85 / 38.89; SSIM drizzle 0.971.
  - 2: 38.10 / 38.58 / 41.31; 37.68 / 36.34.
  - 4: 36.32 / 38.49 / 39.84; 37.42 / 35.58.
- Noise sigma:
  - 0: 57.18 / 58.91 / 45.11; 41.17 / 37.73; SSIM 1.000 / 0.997 / 0.990 /
    0.979.
  - 1: single 47.79, merge 1x 42.80; 40.52 / 37.69.
  - 1.5: single 44.47, merge 1x 42.85; 39.95 / 37.06.
  - 2: 42.01 / 42.07 / 42.83; 39.31 / 36.83.
  - 5: 34.19 / 34.09 / 39.40; 34.82 / 35.61; SSIM 0.901 / 0.976 / 0.894 /
    0.935.
  - 10: 28.19 / 28.07 / 35.20; 29.60 / 32.54; SSIM 0.733 / 0.931 / 0.720 /
    0.826.
- Pose error, pose-seeded (px):
  - 0: merge 41.90, drizzle 36.63, 0.022 px.
  - 0.5: merge 41.84, drizzle 36.67, 0.024 px.
  - 2: merge 40.53, drizzle 35.92, 0.034 px.
  - 8: merge 35.99, drizzle 33.00, 0.081 px.
- Pose error, pose-only (px):
  - 0: merge 41.66, drizzle 36.44.
  - 0.1: merge 37.79, drizzle 34.78, 0.23 px.
  - 0.25: merge 32.39, drizzle 30.56, 0.57 px.
  - 0.5: merge 27.71, drizzle 26.71, 1.14 px.
  - 2: merge 20.47, drizzle 20.13, 4.55 px.
- Image-only registration: merge 41.80, drizzle 36.67, 0.023 px.
- Seed roll error, set apart from the shift error (1 px), by frame size.
  Each line gives single / merge 1x, bicubic 2x / drizzle 2x, then the
  centre and corner placement error:
  - 96 px:
    - 0: 38.54 / 41.90; 37.78 / 36.63; 0.022 / 0.022 px.
    - 0.25 mrad: 38.54 / 41.91; 37.78 / 36.67; 0.023 / 0.042 px.
    - 0.5 mrad: 38.54 / 41.84; 37.78 / 36.67; 0.024 / 0.071 px.
    - 1 mrad (the baseline): 38.54 / 41.49; 37.78 / 36.46; 0.028 /
      0.133 px.
    - 2 mrad: 38.54 / 40.53; 37.78 / 35.92; 0.034 / 0.261 px.
  - 256 px:
    - 0: 38.54 / 42.27; 37.50 / 37.57; 0.014 / 0.014 px.
    - 0.25 mrad: 38.54 / 42.16; 37.50 / 37.38; 0.014 / 0.056 px.
    - 0.5 mrad: 38.54 / 41.89; 37.50 / 37.14; 0.014 / 0.110 px.
    - 1 mrad: 38.54 / 41.13; 37.50 / 36.70; 0.014 / 0.218 px.
    - 2 mrad: 38.54 / 39.35; 37.50 / 35.75; 0.015 / 0.435 px.
  - 512 px:
    - 0: 38.53 / 41.83; 37.58 / 37.48; 0.014 / 0.014 px.
    - 0.25 mrad: 38.53 / 41.65; 37.58 / 37.28; 0.014 / 0.100 px.
    - 0.5 mrad: 38.53 / 41.10; 37.58 / 36.88; 0.015 / 0.198 px.
    - 1 mrad: 38.53 / 39.93; 37.58 / 36.11; 0.016 / 0.394 px.
    - 2 mrad: 38.53 / 37.01; 37.58 / 34.34; 0.018 / 0.788 px.
  - The baseline at 256 and 512 px (roll coupled at 1 mrad) is the 1 mrad
    line: the same draws give the same numbers.
- Lens sigma (px):
  - 0: 38.24 / 38.51 / 35.89; 28.82 / 29.29; SSIM 0.966 / 0.978 / 0.878 /
    0.906.
  - 0.25: 38.49 / 38.58 / 38.15; 32.84 / 32.94.
  - 0.8: 38.61 / 38.50 / 43.42; 39.82 / 39.41.
- Kept share:
  - 0.25 (2 frames): merge 40.48, drizzle 35.12.
  - 1 (8 frames): merge 40.41, drizzle 38.69; SSIM drizzle 0.978.
- Drizzle pixfrac:
  - 0.4: merge 39.80, drizzle 35.88.
  - 1: merge 41.25, drizzle 37.10.
- Unsharp mask amount:
  - 0.5: merge 37.80, drizzle 35.06.
  - 1: merge 31.99, drizzle 32.98.
- Time in Node on a laptop for one 1x and one 2x merge of 96 x 96 frames:
  about 50 to 200 ms. The time scales with pixels times kept frames. The
  lab page reports what the phone takes.

## What the sweep adds over a single measurement

- Plain phase correlation pulls every shift towards zero, and a texture of
  a few pure tones makes it ill-posed; `burst-registration.ts.md`
  describes what each costs and how it is handled.
- The sweep is what shows where the merge does harm: clean frames, a sharp
  lens, pose-only placement. A single point at the baseline shows none of
  the three.

## Follow-ups (not done here)

- Refine roll from the image (two-window phase correlation, or roll in the
  Lucas-Kanade step), so pose roll error stops being the limit. This comes
  first: at a 512 to 768 px crop the seed roll decides whether the merge
  gains at all.
- Measure the relative roll error of real ARCore poses inside a burst (the
  lab page can log it against an image-refined roll).
- Use a robust merge (per-pixel weights from the residual against the
  reference) against moving objects and registration outliers.
- Model rolling shutter: a per-row shift from the pose rate.
- Move the merge into a worker, so the page stays responsive on the phone.
