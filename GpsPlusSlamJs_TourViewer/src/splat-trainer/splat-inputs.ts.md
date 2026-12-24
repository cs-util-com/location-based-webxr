# splat-inputs.ts

## Purpose

From a recording's captures to what Splat.js trains one stretch on: each
photo's camera, seeds from the depth readings and a far background shell
(both coloured from the photos), and the stretch's job. Pure: photo
colours come in through a sampler built by the worker.

## Public API

- `CameraPose` - a raw WebXR camera-to-world pose (the camera looks along
  its -z).
- `ColourAt` - `(u, v) -> [r, g, b] | null`, 0..1 per channel, continuous
  pixel coordinates.
- `WindowPhoto` - `{ name, entry, train, camera, pose, depth, shell }`.
- `WindowJob` - everything the worker needs apart from the photo bytes,
  structured-clonable: `photos`, `evalFrames`, `maxIters`, `deadlineMs`,
  `prepareCapMs`, `keepM`, `trainPositions`, `seedVoxelM`, `shellVoxelM`,
  `shellDistanceM`, `shellGridPx`, `etaMinIterations`, and
  `photoBudgetBytes` when the card's limits are known (set by the GPU
  trainer, not by `planWindowJob`), and `maxSplats` and `lowMem` when the
  settings have them.
- `splatCamera(image, pose, K, width, height) -> SplatCameraEntry` -
  `R = diag(1, -1, -1) * R_c2w^T`, `t = -R * position`.
- `depthSeeds(samples, width, height, colourAt) -> SeedPoint[]` - each
  reading unprojected by the framework's `createDepthUnprojector`,
  coloured at `(screenX * width, screenY * height)`; readings without a
  position or a colour are dropped, a sample without a usable projection
  is skipped.
- `shellSeeds(pose, K, width, height, { distanceM, gridPx }, colourAt)` -
  one point per `gridPx` square at `distanceM` along its centre's ray.
  RangeError for a distance that is not positive or a grid below 1.
- `voxelThin(points, voxelM)` - points in one cube merged into their mean
  position and colour, first-seen order. RangeError for a size that is
  not positive.
- `seedsWithin(seeds, maxSplats)` - the seeds a model of at most
  `maxSplats` splats can start from: all without a limit or when three
  splats each fit, else a third of the limit, evenly spaced over the list.
- `depthNear(capturedAt, samples, maxDtMs)` - the samples within
  `maxDtMs`; none for an untimed photo.
- `planWindowJob(inputs, planned, timeScale, settings) -> WindowJob`.

## Invariants and decisions

- Cameras stay in the raw WebXR world, so the trained splat shares the
  recording's frame.
- Photos are named `frame-<6 digits>.jpg` by capture index, unique within
  a job, in frame order; held-out photos carry no depth and no shell and
  are Splat.js's test set (`evalFrames`).
- The shell goes on every `shellEveryPhoto`-th training photo.
- `maxIters` is `iterationBudget` of the training photo count;
  `deadlineMs` is `deadlineS * 1000 * timeScale`, a scale that is not a
  positive number counting as 1; `keepM` is `keepFraction *
shellDistanceM`.
- Splat.js starts at least three splats per seed and drops what is over its
  limit from the end of the list (`src/session.js`, `src/gs/trainer.js` at
  the pinned commit). The background shell is last in the list, so a low
  limit would cost exactly it; `seedsWithin` thins depth and shell alike
  instead. Without `maxSplats` (a computer) nothing is thinned, and more
  than 200,000 seeds would meet that cut at the library's own 600,000.
- Seeds take their colour from the photos because depth readings carry
  none.

## Tests

`splat-inputs.test.ts`: the camera against a known pose (a point in front
projects to its pixel), depth seeds at their unprojected positions and
colours, the shell's grid, distance and refusals, thinning, the time
window, and the job's photos, names, hold-outs, shell flags, budget,
deadline scale and crop distance; the splat limit and `lowMem` passed on only when set,
and the seeds thinned evenly under it.
