/**
 * EXPERIMENTAL burst photo: the single-frame alternative to the merge.
 * Take the sharpest frame of a burst, denoise it with a bilateral filter
 * whose range follows the measured noise, then apply the unsharp mask the
 * merge uses, and report the noise and the edge width change against the
 * untouched frame. Pure and synchronous.
 *
 * Sidecar: `burst-denoise.ts.md`.
 */

import { sharpnessScore } from '../image-quality.js';
import {
  createFloatImage,
  DEFAULT_UNSHARP,
  luminance,
  unsharpMask,
  type FloatImage,
} from './burst-image.js';
import { selectBurstFrames } from './burst-pipeline.js';
import {
  compareQuality,
  estimateNoiseSigma,
  findEdgeSites,
  measureEdgeWidths,
  type QualityComparison,
} from './burst-quality.js';

/**
 * The smallest range sigma, grey levels. About 4 did as well as the
 * merge on ISP-denoised daylight phone frames, whose noise reads 0.8 to
 * 0.9 grey levels (measured offline on two daylight bursts).
 */
export const BILATERAL_RANGE_FLOOR = 4;

/**
 * Range sigma per grey level of measured noise, used once it exceeds the
 * floor: a neighbour that differs by noise alone keeps most of its
 * weight, while a step several times the noise keeps little. Only takes
 * over above about 1.33 grey levels of noise; no measured burst reached
 * that yet (the daylight bursts read 0.8 to 0.9, where the floor holds).
 */
export const BILATERAL_RANGE_PER_NOISE = 3;

/** Spatial sigma, px: the value measured with the floor on daylight frames. */
export const BILATERAL_SPATIAL_SIGMA = 1;

/** The range sigma for a measured noise: the floor, or 3 times the noise above it; the floor when the noise is not measured (NaN). */
export function bilateralRangeSigma(noiseSigma: number): number {
  return Number.isFinite(noiseSigma)
    ? Math.max(BILATERAL_RANGE_FLOOR, BILATERAL_RANGE_PER_NOISE * noiseSigma)
    : BILATERAL_RANGE_FLOOR;
}

const positive = (v: number): boolean => Number.isFinite(v) && v > 0;

/**
 * Bilateral filter: each pixel becomes the mean of its neighbours within
 * radius `max(1, ceil(2 spatialSigma))`, weighted by a Gaussian of their
 * distance (`spatialSigma`, px) times a Gaussian of their luma difference
 * (`rangeSigma`, grey levels). The weights come from the luma, so every
 * channel of a neighbour gets the same weight and colours do not shift.
 * Neighbours outside the image are left out. Throws `RangeError` for a
 * sigma that is not finite and positive.
 */
export function bilateralFilter(
  img: FloatImage,
  spatialSigma: number,
  rangeSigma: number
): FloatImage {
  if (!positive(spatialSigma) || !positive(rangeSigma)) {
    throw new RangeError(
      `bilateralFilter: sigmas must be finite and positive, got spatial ${spatialSigma}, range ${rangeSigma}`
    );
  }
  const { width: w, height: h, channels: c } = img;
  const r = Math.max(1, Math.ceil(2 * spatialSigma));
  const win: BilateralWindow = {
    img,
    guide: luminance(img).data,
    r,
    spatial: spatialKernel(r, spatialSigma),
    rangeScale: -1 / (2 * rangeSigma * rangeSigma),
    acc: new Float64Array(c),
  };
  const out = createFloatImage(w, h, c);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      // The centre's own weight is 1, so the sum is never 0.
      const weightSum = accumulateWindow(win, x, y);
      const p = (y * w + x) * c;
      for (let ch = 0; ch < c; ch++)
        out.data[p + ch] = win.acc[ch]! / weightSum;
    }
  }
  return out;
}

interface BilateralWindow {
  readonly img: FloatImage;
  readonly guide: Float32Array;
  readonly r: number;
  readonly spatial: Float64Array;
  readonly rangeScale: number;
  /** Per-channel weighted sum of the last window, overwritten per pixel. */
  readonly acc: Float64Array;
}

/** Gaussian distance weights over a (2r+1) x (2r+1) window, row by row. */
function spatialKernel(r: number, sigma: number): Float64Array {
  const side = 2 * r + 1;
  const k = new Float64Array(side * side);
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      k[(dy + r) * side + dx + r] = Math.exp(
        -(dx * dx + dy * dy) / (2 * sigma * sigma)
      );
    }
  }
  return k;
}

/** Fills `win.acc` with the weighted channel sums of the window around (x, y), clipped to the image; returns the weight sum. */
function accumulateWindow(win: BilateralWindow, x: number, y: number): number {
  const { img, guide, r, spatial, rangeScale, acc } = win;
  const { width: w, height: h, channels: c, data } = img;
  const side = 2 * r + 1;
  const x0 = Math.max(0, x - r);
  const x1 = Math.min(w - 1, x + r);
  const centre = guide[y * w + x]!;
  acc.fill(0);
  let weightSum = 0;
  for (let yy = Math.max(0, y - r); yy <= Math.min(h - 1, y + r); yy++) {
    const row = (yy - y + r) * side - x + r;
    for (let xx = x0; xx <= x1; xx++) {
      const d = guide[yy * w + xx]! - centre;
      const weight = spatial[row + xx]! * Math.exp(d * d * rangeScale);
      weightSum += weight;
      const o = (yy * w + xx) * c;
      for (let ch = 0; ch < c; ch++)
        acc[ch] = acc[ch]! + weight * data[o + ch]!;
    }
  }
  return weightSum;
}

export interface DenoiseSingleOptions {
  /** Spatial sigma, px (default `BILATERAL_SPATIAL_SIGMA`). */
  readonly spatialSigma?: number;
  /** Range sigma, grey levels (default `bilateralRangeSigma` of the frame's measured noise). */
  readonly rangeSigma?: number;
  /** Unsharp-mask amount after the filter, 0 for none (default `DEFAULT_UNSHARP.amount`). */
  readonly sharpenAmount?: number;
  /** Unsharp-mask blur sigma, px (default `DEFAULT_UNSHARP.sigma`). */
  readonly sharpenSigma?: number;
  /** Clock in ms for the stage timings (default `performance.now`). */
  readonly now?: () => number;
}

export interface DenoiseSingleResult {
  readonly image: FloatImage;
  /** Index of the frame used: the sharpest by the variance of the Laplacian. */
  readonly reference: number;
  /** The reference's measured noise, grey levels (NaN without a flat block). */
  readonly noiseSigma: number;
  /** The range and spatial sigma the filter ran with. */
  readonly rangeSigma: number;
  readonly spatialSigma: number;
  /** The result against the untouched reference; the change before the unsharp mask is the filter's alone. */
  readonly quality: QualityComparison & {
    readonly edgeWidthChangeUnsharpened: number;
    readonly edgePairsUnsharpened: number;
  };
  readonly timingsMs: {
    readonly select: number;
    readonly denoise: number;
    readonly sharpen: number;
    readonly report: number;
    readonly total: number;
  };
}

/**
 * Denoise and sharpen the sharpest of `frames`. Throws `RangeError` for
 * no frames or an option out of range.
 */
export function denoiseSharpenSingle(
  frames: readonly FloatImage[],
  options: DenoiseSingleOptions = {}
): DenoiseSingleResult {
  const spatialSigma = options.spatialSigma ?? BILATERAL_SPATIAL_SIGMA;
  const amount = options.sharpenAmount ?? DEFAULT_UNSHARP.amount;
  const sharpenSigma = options.sharpenSigma ?? DEFAULT_UNSHARP.sigma;
  const check = (ok: boolean, message: string) => {
    if (!ok) throw new RangeError(`denoiseSharpenSingle: ${message}`);
  };
  check(frames.length > 0, 'no frames');
  check(
    positive(spatialSigma),
    `spatialSigma must be positive, got ${spatialSigma}`
  );
  check(
    options.rangeSigma === undefined || positive(options.rangeSigma),
    `rangeSigma must be positive, got ${options.rangeSigma}`
  );
  check(
    Number.isFinite(amount) && amount >= 0,
    `sharpenAmount must be finite and not negative, got ${amount}`
  );
  check(
    positive(sharpenSigma),
    `sharpenSigma must be positive, got ${sharpenSigma}`
  );

  const now = options.now ?? (() => performance.now());
  const t0 = now();
  const lumas = frames.map(luminance);
  const sharpness = lumas.map((l) => sharpnessScore(l.data, l.width, l.height));
  const { reference } = selectBurstFrames(sharpness, 1);
  const t1 = now();

  const refLuma = lumas[reference]!;
  const noise = estimateNoiseSigma(refLuma);
  const rangeSigma = options.rangeSigma ?? bilateralRangeSigma(noise.sigma);
  const denoised = bilateralFilter(
    frames[reference]!,
    spatialSigma,
    rangeSigma
  );
  const t2 = now();

  const image = unsharpMask(denoised, amount, sharpenSigma);
  const t3 = now();

  const sites = findEdgeSites(refLuma);
  const report = compareQuality(refLuma, luminance(image), noise, sites);
  const before = measureEdgeWidths(refLuma, luminance(denoised), sites);
  const t4 = now();

  return {
    image,
    reference,
    noiseSigma: noise.sigma,
    rangeSigma,
    spatialSigma,
    quality: {
      ...report,
      edgeWidthChangeUnsharpened: before.second / before.first - 1,
      edgePairsUnsharpened: before.pairs,
    },
    timingsMs: {
      select: t1 - t0,
      denoise: t2 - t1,
      sharpen: t3 - t2,
      report: t4 - t3,
      total: t4 - t0,
    },
  };
}
