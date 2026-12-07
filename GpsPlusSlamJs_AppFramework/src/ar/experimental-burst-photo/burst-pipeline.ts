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
  /** Registration window edge, finite and at least 8 (default 256). */
  readonly windowSize?: number;
  /** Unsharp-mask amount on the result, 0 for none (default 0). */
  readonly sharpenAmount?: number;
  /** Scale each frame to the reference's mean brightness (default true). */
  readonly exposureMatch?: boolean;
  /** Clock in ms for the stage timings (default `performance.now`). */
  readonly now?: () => number;
}

interface MergedFrameInfo {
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
 * last. Throws `RangeError` for an empty list or a `keepFraction` outside
 * (0, 1].
 */
export function selectBurstFrames(
  sharpness: readonly number[],
  keepFraction: number
): { reference: number; kept: number[] } {
  if (sharpness.length === 0) {
    throw new RangeError('selectBurstFrames: no frames');
  }
  if (!(keepFraction > 0 && keepFraction <= 1)) {
    throw new RangeError(
      `selectBurstFrames: keepFraction must be in (0, 1], got ${keepFraction}`
    );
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

function check(ok: boolean, message: string): void {
  if (!ok) throw new RangeError(`mergeBurst: ${message}`);
}

function validateOptions(o: MergeBurstOptions): void {
  const scale = o.scale ?? 1;
  check(
    Number.isInteger(scale) && scale >= 1 && scale <= 4,
    `scale must be an integer 1..4, got ${scale}`
  );
  const keep = o.keepFraction ?? 0.5;
  check(keep > 0 && keep <= 1, `keepFraction must be in (0, 1], got ${keep}`);
  const win = o.windowSize ?? 256;
  check(
    Number.isFinite(win) && win >= 8,
    `windowSize must be finite and at least 8, got ${win}`
  );
  const amount = o.sharpenAmount ?? 0;
  check(
    Number.isFinite(amount) && amount >= 0,
    `sharpenAmount must be finite and not negative, got ${amount}`
  );
}

function validateFrames(frames: readonly BurstFrame[]): FloatImage {
  check(frames.length > 0, 'no frames');
  const first = frames[0]!.image;
  const same = (img: FloatImage) =>
    img.width === first.width &&
    img.height === first.height &&
    img.channels === first.channels;
  check(
    frames.every((f) => same(f.image)),
    'every frame must have one size and channel count'
  );
  return first;
}

interface RegisterContext {
  readonly frames: readonly BurstFrame[];
  readonly lumas: readonly FloatImage[];
  readonly reference: number;
  readonly mode: BurstRegistrationMode;
  readonly windowSize: number;
}

/** Place one kept frame in the reference by the chosen registration mode. */
function placeFrame(ctx: RegisterContext, index: number): MergedFrameInfo {
  const { frames, lumas, reference, mode, windowSize } = ctx;
  if (index === reference) {
    return {
      index,
      transform: IDENTITY_TRANSFORM,
      method: 'reference',
      peak: 1,
      gain: 1,
    };
  }
  const refSeed = frames[reference]!.seed ?? null;
  const seed = frames[index]!.seed ?? null;
  const relSeed = seed && refSeed ? relativeTransform(seed, refSeed) : null;
  if (mode === 'pose-only' && relSeed) {
    return {
      index,
      transform: relSeed,
      method: 'seed',
      peak: 0,
      gain: exposureGain(lumas[reference]!, lumas[index]!, relSeed, windowSize),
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
  const first = validateFrames(frames);
  validateOptions(options);
  const now = options.now ?? (() => performance.now());
  const scale = options.scale ?? 1;

  const t0 = now();
  const lumas = frames.map((f) => luminance(f.image));
  const sharpness = lumas.map((l) => sharpnessScore(l.data, l.width, l.height));
  const { reference, kept } = selectBurstFrames(
    sharpness,
    options.keepFraction ?? 0.5
  );
  const t1 = now();

  const ctx: RegisterContext = {
    frames,
    lumas,
    reference,
    mode: options.registration ?? 'pose-seeded',
    windowSize: options.windowSize ?? 256,
  };
  const infos = kept.map((index) => placeFrame(ctx, index));
  const t2 = now();
  const exposureMatch = options.exposureMatch ?? true;

  const inputs: DrizzleInput[] = infos.map((info) => ({
    image: frames[info.index]!.image,
    transform: info.transform,
    // A frame nothing could place is not a view of the reference scene.
    weight: info.method === 'none' ? 0 : 1,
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
