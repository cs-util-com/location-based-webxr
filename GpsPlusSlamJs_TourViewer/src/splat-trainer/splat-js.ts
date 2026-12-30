/**
 * What the run's preparation knows of Splat.js: the form it takes cameras and
 * start points in, and how small it lets a photo become. The page trains with
 * a changed copy of it (`../splat-live/splat-js/`).
 *
 * @see splat-js.ts.md
 */

/** The smallest longer side (px) a training photo is shrunk to when the photos
 *  outgrow the memory budget, as in Splat.js (`adaptiveTrainCap` in its
 *  `src/io/frames.js`); a smaller photo is never enlarged. */
export const SPLAT_JS_MIN_TRAIN_DIM = 320;

/** One camera of Splat.js's ground-truth list (`parseCameras`): OpenCV
 *  world-to-camera, intrinsics in pixels of a `width` x `height` photo. */
export interface SplatCameraEntry {
  readonly image: string;
  readonly R_w2c_rowmajor: readonly number[];
  readonly t_w2c: readonly number[];
  readonly fx: number;
  readonly fy: number;
  readonly cx: number;
  readonly cy: number;
  readonly width: number;
  readonly height: number;
}

/** A seed point: world position (raw WebXR), colour in [0, 1]. */
export interface SeedPoint {
  readonly X: readonly [number, number, number];
  readonly rgb: readonly [number, number, number];
}
