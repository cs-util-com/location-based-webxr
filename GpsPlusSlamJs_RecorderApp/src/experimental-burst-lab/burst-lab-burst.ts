/**
 * EXPERIMENTAL burst photo lab: the pure part. Crops each camera grab to
 * its centre square, collects the burst, and runs the framework's
 * experimental burst merge on it with the pose seeds, returning the
 * sharpest single frame and the merge as RGBA plus a summary of the time
 * each stage took.
 *
 * Sidecar: `burst-lab-burst.ts.md`.
 */

import {
  floatImageToRgba,
  resizeBicubic,
  rgbaToFloatImage,
  type FloatImage,
  type RgbaPixels,
} from 'gps-plus-slam-app-framework/ar/experimental-burst-photo/burst-image';
import { mergeBurst } from 'gps-plus-slam-app-framework/ar/experimental-burst-photo/burst-pipeline';
import { transformFromPoses } from 'gps-plus-slam-app-framework/ar/experimental-burst-photo/burst-pose-seed';
import type {
  CameraIntrinsics,
  Pose,
} from 'gps-plus-slam-app-framework/ar/qr/qr-pose';

/** One camera image read back during the session, with its pose. */
export interface LabGrab {
  /** Top-left RGBA of the whole camera image. */
  readonly rgba: RgbaPixels;
  /** Camera pose (camera to the session's reference space). */
  readonly pose: Pose;
  /** Intrinsics of the whole camera image. */
  readonly intrinsics: CameraIntrinsics;
  /** XR frame time in ms (the animation-loop timestamp). */
  readonly timeMs: number;
  /** Time the readback took in ms. */
  readonly readbackMs: number;
}

/** One burst frame: the centre crop of a grab. */
export interface LabFrame {
  /** RGB, 0-255. */
  readonly image: FloatImage;
  readonly pose: Pose;
  /** Intrinsics of the crop (principal point moved with it). */
  readonly intrinsics: CameraIntrinsics;
  readonly timeMs: number;
  readonly readbackMs: number;
}

/**
 * The centre square of `size` (clamped to the shorter edge) as an RGB
 * float image, with the intrinsics moved to the crop.
 */
export function cropGrab(grab: LabGrab, size: number): LabFrame {
  const { width, height, data } = grab.rgba;
  const edge = Math.max(1, Math.min(Math.floor(size), width, height));
  const x0 = Math.floor((width - edge) / 2);
  const y0 = Math.floor((height - edge) / 2);
  const crop = new Uint8ClampedArray(edge * edge * 4);
  for (let y = 0; y < edge; y++) {
    const start = ((y0 + y) * width + x0) * 4;
    crop.set(data.subarray(start, start + edge * 4), y * edge * 4);
  }
  const { fx, fy, cx, cy } = grab.intrinsics;
  return {
    image: rgbaToFloatImage({ data: crop, width: edge, height: edge }, 'rgb'),
    pose: grab.pose,
    intrinsics: { fx, fy, cx: cx - x0, cy: cy - y0 },
    timeMs: grab.timeMs,
    readbackMs: grab.readbackMs,
  };
}

export interface BurstCollector {
  /** Add a frame; true exactly when this frame fills the burst. */
  add(frame: LabFrame): boolean;
  readonly frames: readonly LabFrame[];
}

/** Collects `count` frames (at least two). */
export function createBurstCollector(count: number): BurstCollector {
  if (!Number.isInteger(count) || count < 2) {
    throw new RangeError(
      `createBurstCollector: count must be an integer of 2 or more, got ${count}`
    );
  }
  const frames: LabFrame[] = [];
  return {
    add(frame) {
      if (frames.length >= count) return false;
      frames.push(frame);
      return frames.length === count;
    },
    frames,
  };
}

/** The three lab settings the memory budget depends on. */
export interface LabBudgetSettings {
  readonly frames: number;
  readonly cropSize: number;
  /** Output pixels per input pixel. */
  readonly scale: number;
}

/**
 * Buffer bytes a lab merge holds at its peak, the end of the drizzle: per
 * burst pixel the float RGB frame and its luma (16 bytes), per output
 * pixel the drizzle's float64 sums, its weights, the bicubic fill and the
 * output (52 bytes). Measured in Node over the settings grid, the peak
 * resident memory grows by this plus 20 to 50 MB.
 */
export function labMergeBytes(settings: LabBudgetSettings): number {
  const { frames, cropSize, scale } = settings;
  const out = scale * cropSize;
  return frames * cropSize * cropSize * 16 + out * out * 52;
}

/**
 * The merge's buffer budget: 160 MB, about half of the 300 MB the largest
 * setting reached, which risks the tab on a phone, leaving room for
 * WebGL, three.js and the readback. Not measured on a phone, so the
 * number is provisional. It caps 8 frames at 768 px and 2x, and 16 frames
 * at 768 px at either scale; any budget from 122 to 181 MB caps the same.
 */
export const LAB_MERGE_BUDGET_BYTES = 160e6;

export const withinLabBudget = (settings: LabBudgetSettings): boolean =>
  labMergeBytes(settings) <= LAB_MERGE_BUDGET_BYTES;

export interface LabMergeOptions {
  /** Output pixels per input pixel, 1 or 2. */
  readonly scale: number;
  /** Depth the pose seed assumes for the scene, metres (default 2). */
  readonly sceneDepthM?: number;
  /** Clock in ms (default `performance.now`). */
  readonly now?: () => number;
}

export interface LabMergeResult {
  /** The sharpest frame, bicubic-upscaled to the merge's size. */
  readonly single: RgbaPixels;
  readonly merged: RgbaPixels;
  /** What happened, one line each, for the page. */
  readonly lines: readonly string[];
}

const ms = (v: number) => `${Math.round(v)} ms`;

/**
 * Merge the burst. Every frame is seeded from its pose relative to the
 * first; at 1x the sharpest half is kept, at 2x every frame (the sweep
 * shows super-resolution needs them all). Throws `RangeError` for fewer
 * than two frames (the framework's own errors pass through).
 */
export function runLabMerge(
  frames: readonly LabFrame[],
  options: LabMergeOptions
): LabMergeResult {
  if (frames.length < 2) {
    throw new RangeError('runLabMerge: needs at least two frames');
  }
  const depth = options.sceneDepthM ?? 2;
  const first = frames[0]!;
  const burst = frames.map((f) => ({
    image: f.image,
    seed: transformFromPoses(
      first.pose,
      f.pose,
      f.intrinsics,
      f.image.width,
      f.image.height,
      depth
    ),
  }));
  const result = mergeBurst(burst, {
    scale: options.scale,
    keepFraction: options.scale === 1 ? 0.5 : 1,
    ...(options.now ? { now: options.now } : {}),
  });
  const reference = frames[result.reference]!;
  const t = result.timingsMs;
  const methods = result.frames.map((f) => f.method);
  const count = (m: string) => methods.filter((x) => x === m).length;
  const readback = frames.reduce((s, f) => s + f.readbackMs, 0) / frames.length;
  return {
    single: floatImageToRgba(resizeBicubic(reference.image, options.scale)),
    merged: floatImageToRgba(result.image),
    lines: [
      `${frames.length} frames over ${ms(frames[frames.length - 1]!.timeMs - first.timeMs)}, ` +
        `${first.image.width} px crop, readback ${readback.toFixed(1)} ms per frame`,
      `${result.kept.length} merged at ${options.scale}x, reference frame ${result.reference + 1}; ` +
        `placed by image ${count('image')}, by pose ${count('seed')}, unplaced ${count('none')}`,
      `merge ${ms(t.total)} on this device (select ${ms(t.select)}, register ${ms(t.register)}, ` +
        `drizzle ${ms(t.merge)})`,
    ],
  };
}
