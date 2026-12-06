/**
 * EXPERIMENTAL burst photo merge: the two image-quality metrics the
 * experiment's verdicts rest on, PSNR and SSIM against a ground truth.
 *
 * Sidecar: `burst-metrics.ts.md`.
 */

import { cropImage, gaussianBlur, type FloatImage } from './burst-image.js';

export interface MetricOptions {
  /** The value range's top (default 255). */
  readonly peak?: number;
  /** Pixels left out at every border (default 0). */
  readonly margin?: number;
}

function interior(
  a: FloatImage,
  b: FloatImage,
  margin: number
): [FloatImage, FloatImage] {
  if (
    a.width !== b.width ||
    a.height !== b.height ||
    a.channels !== b.channels
  ) {
    throw new RangeError(
      `burst-metrics: shapes differ (${a.width}x${a.height}x${a.channels} vs ${b.width}x${b.height}x${b.channels})`
    );
  }
  if (margin <= 0) return [a, b];
  const w = a.width - 2 * margin;
  const h = a.height - 2 * margin;
  return [
    cropImage(a, margin, margin, w, h),
    cropImage(b, margin, margin, w, h),
  ];
}

/**
 * Peak signal-to-noise ratio in dB over all channels:
 * `10 log10(peak^2 / MSE)`, `Infinity` for identical images. Throws
 * `RangeError` for images of different shape or a margin that leaves no
 * pixel.
 */
export function psnr(
  a: FloatImage,
  b: FloatImage,
  options: MetricOptions = {}
): number {
  const peak = options.peak ?? 255;
  const [x, y] = interior(a, b, Math.floor(options.margin ?? 0));
  let sum = 0;
  for (let i = 0; i < x.data.length; i++) {
    const d = x.data[i]! - y.data[i]!;
    sum += d * d;
  }
  const mse = sum / x.data.length;
  return mse === 0 ? Infinity : 10 * Math.log10((peak * peak) / mse);
}

/**
 * Mean structural similarity (Wang et al. 2004: Gaussian window sigma 1.5,
 * K1 0.01, K2 0.03), averaged over channels. 1 for identical images. Same
 * errors as {@link psnr}.
 */
export function ssim(
  a: FloatImage,
  b: FloatImage,
  options: MetricOptions = {}
): number {
  const peak = options.peak ?? 255;
  const [x, y] = interior(a, b, Math.floor(options.margin ?? 0));
  const c1 = (0.01 * peak) ** 2;
  const c2 = (0.03 * peak) ** 2;
  const n = x.data.length;
  const xx = { ...x, data: new Float32Array(n) };
  const yy = { ...y, data: new Float32Array(n) };
  const xy = { ...x, data: new Float32Array(n) };
  for (let i = 0; i < n; i++) {
    xx.data[i] = x.data[i]! * x.data[i]!;
    yy.data[i] = y.data[i]! * y.data[i]!;
    xy.data[i] = x.data[i]! * y.data[i]!;
  }
  const mx = gaussianBlur(x, 1.5).data;
  const my = gaussianBlur(y, 1.5).data;
  const sxx = gaussianBlur(xx, 1.5).data;
  const syy = gaussianBlur(yy, 1.5).data;
  const sxy = gaussianBlur(xy, 1.5).data;
  let total = 0;
  for (let i = 0; i < n; i++) {
    const mux = mx[i]!;
    const muy = my[i]!;
    const vx = sxx[i]! - mux * mux;
    const vy = syy[i]! - muy * muy;
    const cov = sxy[i]! - mux * muy;
    total +=
      ((2 * mux * muy + c1) * (2 * cov + c2)) /
      ((mux * mux + muy * muy + c1) * (vx + vy + c2));
  }
  return total / n;
}
