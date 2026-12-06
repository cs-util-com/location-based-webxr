# Experimental: a sharper photo from a short burst of WebXR camera frames

Status: experiment. Everything this plan builds carries "experimental" in its
folder or file name and in its sidecar, and nothing in the apps links to it.

## Question

When the user takes a photo in AR, can a short burst of camera frames give a
better single photo than one frame: less motion blur, less noise, and maybe
more detail? Later the same merged frames could feed Gaussian splatting. It
is not meant for feature matching.

## What the AR session gives us, and how that bounds the gain

- **The only camera image during a WebXR AR session in Chrome on Android is
  the WebXR raw camera image** (`camera-access`): ARCore's GPU texture,
  cropped to the screen's aspect, about 886 x 1920 on one tested phone. A
  `getUserMedia` stream of the rear camera during the session would most
  likely take the camera from ARCore, so the burst is a run of consecutive
  WebXR frames, never full-resolution stills.
- **Per frame we get:** the camera texture (read back with the existing
  `CameraBlitCapture.captureToRgba`, top-left RGBA), the viewer pose of the
  same frame, and the view's projection matrix, from which
  `intrinsicsFromProjection` gives pinhole intrinsics for the read-back size.
- **What that bounds:**
  - Resolution: the merge starts from about 1.7 MP frames, so even a perfect
    2x merge stays below an ordinary phone still. The experiment can show a
    relative gain over one WebXR frame, not a better photo than the camera
    app.
  - Aliasing: a resolution gain needs aliased detail in the input. ARCore's
    image has passed demosaicing, denoising, possibly sharpening and a
    resample to the texture size, all of which low-pass it. The synthetic
    sweep therefore varies an "optical blur" in front of the sampling; where
    it is strong the 2x gain must vanish, and that is the likely real case.
  - Noise: the ISP already denoises (often temporally), so the real noise is
    lower and spatially correlated; averaging gains less than the
    square-root-of-N of white noise.
  - Frame rate and exposure: 30 frames per second with exposures up to about
    33 ms, so hand motion blurs single frames, and a burst of 8 spans about
    a quarter second.
  - Readback cost: each full-size readback is about 6.8 MB of RGBA; the lab
    page measures whether it keeps up with consecutive frames.

## Pipeline (pure functions, framework `src/ar/experimental-burst-photo/`)

1. **Frame selection by sharpness.** The existing variance-of-Laplacian
   `sharpnessScore` on luminance; the sharpest frame becomes the reference,
   the sharpest fraction of the burst is kept.
2. **Alignment seeded by the pose.** From the two camera poses, the
   intrinsics and an assumed scene depth, predict where the frame's centre
   and x axis land in the reference (translation plus roll). The pose alone
   is not sub-pixel accurate (0.1 degree is about 2 px at this focal
   length, and pose and image timing can differ), so it only seeds:
3. **Image registration refines the translation:** phase correlation on a
   windowed centre crop (integer peak plus a parabolic sub-pixel fit), then
   a few Lucas-Kanade iterations for the sub-pixel residual. A weak peak
   falls back to the pose seed.
4. **Exposure match:** each kept frame is scaled to the reference's mean
   over the aligned window.
5. **Drizzle merge** onto a grid `scale` times finer: every input pixel
   shrinks to a drop of `pixfrac` and is added, by area overlap, into the
   output pixels it covers after its transform; output pixels no drop
   reached take the bicubic upscale of the reference.
6. **Optional deblur:** an unsharp mask on the merged result.

Out of scope for this experiment: per-pixel robustness against moving
objects, rolling-shutter correction, a worker.

## Limits the experiment states

- Rolling shutter: rows are exposed at different times, so under motion a
  frame is sheared, not shifted; a global translation fits it only roughly.
- Exposure and white balance changes inside the burst: the mean match
  handles gain only.
- Moving objects ghost in the merge; nothing rejects them yet.
- Rotation: roll comes from the pose, only translation is refined.
- Parallax: the pose seed assumes one scene depth.

## Measurement

- **Synthetic data only, with known ground truth:** a procedural scene
  (edges, disks, thin bars, gratings above the low-resolution Nyquist limit)
  is rendered at high resolution, then each burst frame samples it under a
  known sub-pixel transform, with optical blur, a per-frame motion blur, box
  integration over the low-resolution pixel, Gaussian noise and 8-bit
  quantisation. Never a real photo.
- **Compared against the ground truth (PSNR and SSIM on luminance):** the
  first frame (one tap), the sharpest single frame, the merge at scale 1,
  and at scale 2 the bicubic upscale of the sharpest frame against the 2x
  drizzle.
- **Swept, one parameter at a time around a baseline:** burst size (2, 4,
  8, 16), shift spread, motion blur length, noise, pose error, optical blur,
  kept fraction and the registration mode (pose only, image only, pose
  seeded). The findings doc says where a plausible value reverses the
  verdict.
- The fast gate runs a small form of the sweep that pins the verdicts; the
  full table runs with `SWEEP=1`.
- **On the phone:** a standalone lab page in the recorder app, linked from
  nothing, captures a burst of WebXR frames, shows the sharpest single frame
  and the merge side by side, and states the capture and processing times.

## Steps

1. Move the private FFT out of `image-quality.ts` into a shared module, so
   phase correlation uses the same one.
2. Core modules with tests first: image helpers and metrics, pose seed,
   registration, drizzle, the pipeline, the synthetic generator and the
   sweep.
3. Findings doc with the swept numbers.
4. The lab page and its isolation test.
