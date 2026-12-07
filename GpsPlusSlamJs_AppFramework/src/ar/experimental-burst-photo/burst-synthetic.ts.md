# burst-synthetic.ts (EXPERIMENTAL, test only)

## Purpose

The synthetic burst behind the experiment's numbers. It renders a scene
with a known ground truth the way a small camera would, merges the burst,
and scores everything against the truth. It is imported only by tests
(`burst-synthetic.test.ts`, `burst-sweep.test.ts`). Every fixture is
generated, never a real photo.

## Public API

- `makeScene(options)` returns a `SyntheticScene`. The options are
  `width`, `height`, `opticalSigma = 0.5`, `oversample = 8`, `margin = 16`
  and `seed = 1`.
  - The scene is a seeded set of disks (radius 0.6 to 5 px) and thin bars
    (0.25 to 1.25 px thick) over a smooth background.
  - It is rasterised at `oversample` raster pixels per frame pixel, with
    `margin` frame pixels beyond every edge.
  - It is then blurred by the lens sigma.
- `renderFrame(scene, options)` - one frame.
  - Options: `toScene`, `scale = 1`, `subsamples = 4`, `blurLength`,
    `blurAngle`, `noiseSigma`, `rng`, `quantize = true`.
  - Noise needs `rng`: `noiseSigma > 0` without one throws `RangeError`,
    so every frame is repeatable from its seed.
  - Pixel point `p` shows the scene at `toScene(p)`, the merge's
    convention.
  - Each pixel averages `subsamples^2` area samples, times the motion-blur
    steps along the line.
- `runBurstExperiment(config)` - renders a burst, merges it at 1x and 2x,
  and scores the results.
  - The burst has `frames` frames with a uniform shift `spreadPx`, roll up
    to `maxRotationRad`, a blur length uniform up to `blurPx`, Gaussian
    `noiseSigma`, and a pose seed with `poseErrorPx` of shift error and
    `seedRollErrorRad` of roll error (null, the default, couples it at
    0.001 rad per pixel of shift error).
  - It returns PSNR and SSIM for `first`, `single`, `merged1x`, `bicubic2x`
    and `drizzle2x`, the RMS placement error at the image centre
    (`registrationErrorPx`, blind to roll) and at the four corners
    (`cornerErrorPx`), the kept count and the merge times.

## Invariants & assumptions

- A 2x render with 2 subsamples box-averages exactly to the 1x render with
  4, so the 2x truth is the same camera at twice the resolution.
- It is deterministic for a seed. Scenes are cached by size, lens and seed
  (at most nine at a time).
- Not modelled: rolling shutter, parallax, moving objects, correlated
  (denoised) noise. The findings doc
  (`GpsPlusSlamJs_AppFramework/docs/2026-12-06-0711-experimental-burst-photo-merge-findings.md`) names what each would change.

## Tests

- `burst-synthetic.test.ts` covers:
  - the 2x and 1x consistency;
  - the transform convention;
  - the noise sigma and the quantisation;
  - motion blur lowering sharpness;
  - detail above the 1x Nyquist limit unless the lens blurs it;
  - repeatability;
  - the roll error knob and the corner placement error.
