/**
 * EXPERIMENTAL burst photo merge: the whole pipeline. Select the sharpest
 * frames, register each against the sharpest (seeded by the poses), match
 * exposure, drizzle them onto a grid `scale` times finer, optionally
 * sharpen. Pure and synchronous; the caller decides where it runs.
 *
 * Sidecar: `burst-pipeline.ts.md`.
 */

import { sharpnessScore } from '../image-quality.js';
import {
  luminance,
  resizeBicubic,
  unsharpMask,
  type FloatImage,
} from './burst-image.js';
import { drizzle, type DrizzleInput } from './burst-drizzle.js';
import { exposureGain, registerFrame } from './burst-registration.js';
import {
  IDENTITY_TRANSFORM,
  relativeTransform,
  type BurstTransform,
} from './burst-transform.js';

export interface BurstFrame {
  /** One channel (luma) or three (RGB), 0-255. */
  readonly image: FloatImage;
  /**
   * Frame to a common frame (for example the first frame of the burst),
   * from the camera poses (`transformFromPoses`); absent without a pose.
   */
  readonly seed?: BurstTransform | null;
}

/**
 * `pose-seeded`: the pose seed refined by the image (default).
 * `image-only`: the image alone. `pose-only`: the pose seed unrefined
 * (frames without a seed fall back to the image).
 */
export type BurstRegistrationMode = 'pose-seeded' | 'image-only' | 'pose-only';

export interface MergeBurstOptions {
  /** Output pixels per input pixel, integer 1..4 (default 1). */
  readonly scale?: number;
  /** Drizzle drop size, (0, 1] (default 0.7). */
  readonly pixfrac?: number;
  /** Share of the burst kept, sharpest first, (0, 1] (default 0.5); at least one frame. */
  readonly keepFraction?: number;
  readonly registration?: BurstRegistrationMode;
  /** Registration window edge (default 256). */
  readonly windowSize?: number;
  /** Unsharp-mask amount on the result, 0 for none (default 0). */
  readonly sharpenAmount?: number;
  /** Scale each frame to the reference's mean brightness (default true). */
  readonly exposureMatch?: boolean;
  /** Clock in ms for the stage timings (default `performance.now`). */
  readonly now?: () => number;
}

export interface MergedFrameInfo {
  readonly index: number;
  /** Frame to reference. */
  readonly transform: BurstTransform;
  readonly method: 'reference' | 'image' | 'seed' | 'none';
  readonly peak: number;
  readonly gain: number;
}

export interface MergeBurstResult {
  readonly image: FloatImage;
  /** Index of the sharpest frame, whose geometry the result has. */
  readonly reference: number;
  /** Merged frames, sharpest first. */
  readonly kept: readonly number[];
  /** Variance-of-Laplacian sharpness per input frame. */
  readonly sharpness: readonly number[];
  readonly frames: readonly MergedFrameInfo[];
  readonly timingsMs: {
    readonly select: number;
    readonly register: number;
    readonly merge: number;
    readonly sharpen: number;
    readonly total: number;
  };
}

/**
 * Rank frames by sharpness: the sharpest is the reference, the sharpest
 * `max(1, round(keepFraction * n))` are kept. A non-finite score ranks
 * last. Throws `RangeError` for an empty list.
 */
export function selectBurstFrames(
  sharpness: readonly number[],
  keepFraction: number
): { reference: number; kept: number[] } {
  if (sharpness.length === 0) {
    throw new RangeError('selectBurstFrames: no frames');
  }
  const score = (i: number) => {
    const s = sharpness[i]!;
    return Number.isFinite(s) ? s : -Infinity;
  };
  const order = sharpness
    .map((_, i) => i)
    .sort((a, b) => score(b) - score(a) || a - b);
  const count = Math.min(
    order.length,
    Math.max(1, Math.round(keepFraction * order.length))
  );
  return { reference: order[0]!, kept: order.slice(0, count) };
}

function validateOptions(o: MergeBurstOptions): void {
  const scale = o.scale ?? 1;
  if (!Number.isInteger(scale) || scale < 1 || scale > 4) {
    throw new RangeError(
      `mergeBurst: scale must be an integer 1..4, got ${scale}`
    );
  }
  const keep = o.keepFraction ?? 0.5;
  if (!(keep > 0 && keep <= 1)) {
    throw new RangeError(
      `mergeBurst: keepFraction must be in (0, 1], got ${keep}`
    );
  }
  const amount = o.sharpenAmount ?? 0;
  if (!Number.isFinite(amount) || amount < 0) {
    throw new RangeError(
      `mergeBurst: sharpenAmount must be finite and not negative, got ${amount}`
    );
  }
}

/**
 * Merge a burst into one image with the reference frame's geometry. Throws
 * `RangeError` for an empty burst, frames of different size or channel
 * count, or an option out of range (drizzle's own errors pass through).
 */
export function mergeBurst(
  frames: readonly BurstFrame[],
  options: MergeBurstOptions = {}
): MergeBurstResult {
  if (frames.length === 0) throw new RangeError('mergeBurst: no frames');
  const first = frames[0]!.image;
  for (const f of frames) {
    if (
      f.image.width !== first.width ||
      f.image.height !== first.height ||
      f.image.channels !== first.channels
    ) {
      throw new RangeError(
        'mergeBurst: every frame must have one size and channel count'
      );
    }
  }
  validateOptions(options);
  const now = options.now ?? (() => performance.now());
  const scale = options.scale ?? 1;
  const mode = options.registration ?? 'pose-seeded';
  const windowSize = options.windowSize ?? 256;
  const exposureMatch = options.exposureMatch ?? true;

  const t0 = now();
  const lumas = frames.map((f) => luminance(f.image));
  const sharpness = lumas.map((l) => sharpnessScore(l.data, l.width, l.height));
  const { reference, kept } = selectBurstFrames(
    sharpness,
    options.keepFraction ?? 0.5
  );
  const t1 = now();

  const refSeed = frames[reference]!.seed ?? null;
  const infos: MergedFrameInfo[] = kept.map((index) => {
    if (index === reference) {
      return {
        index,
        transform: IDENTITY_TRANSFORM,
        method: 'reference',
        peak: 1,
        gain: 1,
      };
    }
    const seed = frames[index]!.seed ?? null;
    const relSeed = seed && refSeed ? relativeTransform(seed, refSeed) : null;
    if (mode === 'pose-only' && relSeed) {
      return {
        index,
        transform: relSeed,
        method: 'seed',
        peak: 0,
        gain: exposureGain(
          lumas[reference]!,
          lumas[index]!,
          relSeed,
          windowSize
        ),
      };
    }
    const r = registerFrame(
      lumas[reference]!,
      lumas[index]!,
      mode === 'image-only' ? null : relSeed,
      { windowSize }
    );
    return {
      index,
      transform: r.transform,
      method: r.method,
      peak: r.peak,
      gain: r.gain,
    };
  });
  const t2 = now();

  const inputs: DrizzleInput[] = infos.map((info) => ({
    image: frames[info.index]!.image,
    transform: info.transform,
    gain: exposureMatch ? info.gain : 1,
  }));
  const merged = drizzle(inputs, {
    width: first.width,
    height: first.height,
    scale,
    pixfrac: options.pixfrac ?? 0.7,
    fill: resizeBicubic(frames[reference]!.image, scale),
  }).image;
  const t3 = now();

  const image = unsharpMask(merged, options.sharpenAmount ?? 0);
  const t4 = now();

  return {
    image,
    reference,
    kept,
    sharpness,
    frames: infos,
    timingsMs: {
      select: t1 - t0,
      register: t2 - t1,
      merge: t3 - t2,
      sharpen: t4 - t3,
      total: t4 - t0,
    },
  };
}
