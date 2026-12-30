# splat-js.ts

## Purpose

What the run's preparation knows of Splat.js (MIT licence,
https://github.com/arrival-space/splat.js): the form it takes cameras and start points
in, and how small it lets a photo become. The page trains with a changed copy of it
(`../splat-live/splat-js/`, `trainer.js.md` names the commit).

## Public API

- `SplatCameraEntry` - one photo's camera: OpenCV world-to-camera
  `R_w2c_rowmajor`, `t_w2c`, pixel intrinsics of a `width` x `height` photo.
- `SeedPoint` - a start point: `X`, `rgb` in 0..1.
- `SPLAT_JS_MIN_TRAIN_DIM` - 320, the longer side (px) below which no photo is
  shrunk, whatever the budget; the card check counts with it (`gpu-trainer.ts`) and so
  does the page's own sizing (`../splat-live/live-photos.ts`).

## Tests

None of its own: types and one number. `gpu-trainer.test.ts` holds which side the
number is for.
