/**
 * EXPERIMENTAL burst photo merge: registration of one burst frame against
 * the reference by a homography, fitted with an inverse-compositional
 * Lucas-Kanade on a luma pyramid. Gain and offset are solved with the
 * geometry, capped-influence weights keep moving things from dragging the fit, and
 * the roll comes from the image (the pose only seeds the fit).
 *
 * Sidecar: `burst-homography-fit.ts.md`.
 */

import {
  createFloatImage,
  cropImage,
  gaussianBlur,
  sampleBilinear,
  type FloatImage,
} from './burst-image.js';
import {
  IDENTITY_HOMOGRAPHY,
  multiplyHomography,
  invertHomography,
  translationHomography,
  type Homography,
} from './burst-homography.js';
import { largestPow2AtMost } from '../fft2d.js';
import { warpBand } from './burst-warp.js';
import { phaseCorrelate } from './burst-registration.js';

export interface HomographyFitOptions {
  /** Start, reference to frame in pixels (from the pose); identity when absent. */
  readonly seed?: Homography | null;
  /** Coarsest pyramid level edge (default 48): halving stops before an edge below it. */
  readonly minLevelSize?: number;
  /** Levels with a shorter edge than this fit an affine map only (default 128). */
  readonly homographyFromSize?: number;
}

export interface HomographyFit {
  /** Reference to frame, in pixels. */
  readonly refToFrame: Homography;
  /** The frame is about `gain * reference + offset` (luma, 0-255 scale). */
  readonly gain: number;
  readonly offset: number;
  /** `image`: fitted; `seed`: nothing to fit (no texture) or a wild result, the seed kept. */
  readonly method: 'image' | 'seed';
  /** Robust standard deviation of the last residual (1.4826 MAD), grey levels. */
  readonly residualSigma: number;
}

/** Iteration caps from the finest level up: the coarse levels do most of the work. */
const ITERATIONS = [8, 15, 30];
/** Stop a level once the update moves no corner by more than this (level pixels). */
const STEP_DONE_PX = 2e-3;
/** Coarser levels stop sooner: the next level refines what they leave. */
const STEP_DONE_COARSE_PX = 1e-2;
/** Tuning constant of the capped-influence weights, in robust standard deviations. */
const WEIGHT_CAP_K = 1.345;
/** Residuals sampled for the robust sigma. */
const SIGMA_SAMPLES = 32768;
/** Blur before the gain refit, so the bilinear warp's loss of fine contrast does not read as a lower gain. */
const PHOTOMETRIC_BLUR = 2;
/** A level with more pixels than this samples every k-th row and column, so it uses about this many. */
const MAX_SAMPLES = 70_000;

/** 2 x 2 box average; an odd last row or column is dropped. */
function halve(img: FloatImage): FloatImage {
  const w = Math.floor(img.width / 2);
  const h = Math.floor(img.height / 2);
  const out = createFloatImage(w, h, 1);
  const src = img.data;
  const sw = img.width;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = 2 * y * sw + 2 * x;
      out.data[y * w + x] =
        0.25 * (src[i]! + src[i + 1]! + src[i + sw]! + src[i + sw + 1]!);
    }
  }
  return out;
}

function pyramid(img: FloatImage, minSize: number): FloatImage[] {
  const levels = [img];
  for (;;) {
    const last = levels[levels.length - 1]!;
    if (Math.min(last.width, last.height) / 2 < minSize) return levels;
    levels.push(halve(last));
  }
}

/** Normalised coordinates: u = (x - cx) / s with s half the longer edge, so every level shares one frame. */
interface Norm {
  readonly s: number;
  readonly cx: number;
  readonly cy: number;
}

function toNormalized(h: Homography, n: Norm): Homography {
  const toN: Homography = [
    1 / n.s,
    0,
    -n.cx / n.s,
    0,
    1 / n.s,
    -n.cy / n.s,
    0,
    0,
    1,
  ];
  const fromN: Homography = [n.s, 0, n.cx, 0, n.s, n.cy, 0, 0, 1];
  return multiplyHomography(toN, multiplyHomography(h, fromN));
}

function fromNormalized(hn: Homography, n: Norm): Homography {
  const toN: Homography = [
    1 / n.s,
    0,
    -n.cx / n.s,
    0,
    1 / n.s,
    -n.cy / n.s,
    0,
    0,
    1,
  ];
  const fromN: Homography = [n.s, 0, n.cx, 0, n.s, n.cy, 0, 0, 1];
  return multiplyHomography(fromN, multiplyHomography(hn, toN));
}

/** The reference side of one level: values, gradients in normalised units and coordinates of the pixels used. */
interface Template {
  readonly t: Float32Array;
  readonly tu: Float32Array;
  readonly tv: Float32Array;
  readonly u: Float32Array;
  readonly v: Float32Array;
  readonly count: number;
}

function template(
  ref: FloatImage,
  f: number,
  n: Norm,
  stride: number
): Template {
  const { width: w, height: h, data } = ref;
  // No interior pixel (width or height under 3): no samples, not a negative size.
  const cap =
    Math.ceil(Math.max(0, w - 2) / stride) *
    Math.ceil(Math.max(0, h - 2) / stride);
  const t = new Float32Array(cap);
  const tu = new Float32Array(cap);
  const tv = new Float32Array(cap);
  const u = new Float32Array(cap);
  const v = new Float32Array(cap);
  const g = (0.5 * n.s) / f;
  let k = 0;
  for (let y = 1; y < h - 1; y += stride) {
    for (let x = 1; x < w - 1; x += stride) {
      const i = y * w + x;
      t[k] = data[i]!;
      tu[k] = g * (data[i + 1]! - data[i - 1]!);
      tv[k] = g * (data[i + w]! - data[i - w]!);
      u[k] = ((x + 0.5) * f - n.cx) / n.s;
      v[k] = ((y + 0.5) * f - n.cy) / n.s;
      k += 1;
    }
  }
  return { t, tu, tv, u, v, count: k };
}

/** Cholesky solve of the symmetric system a x = b (n x n, row-major); null when not positive definite. */
function solveSpd(
  a: Float64Array,
  b: Float64Array,
  n: number
): Float64Array | null {
  const l = cholesky(a, n);
  if (!l) return null;
  const y = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let s = b[i]!;
    for (let k = 0; k < i; k++) s -= l[i * n + k]! * y[k]!;
    y[i] = s / l[i * n + i]!;
  }
  const x = new Float64Array(n);
  for (let i = n - 1; i >= 0; i--) {
    let s = y[i]!;
    for (let k = i + 1; k < n; k++) s -= l[k * n + i]! * x[k]!;
    x[i] = s / l[i * n + i]!;
  }
  return x;
}

/** Lower Cholesky factor of `a` (n x n, row-major); null when not positive definite. */
function cholesky(a: Float64Array, n: number): Float64Array | null {
  const l = new Float64Array(n * n);
  let maxDiag = 0;
  for (let i = 0; i < n; i++) maxDiag = Math.max(maxDiag, a[i * n + i]!);
  if (!(maxDiag > 0)) return null;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let s = a[i * n + j]!;
      for (let k = 0; k < j; k++) s -= l[i * n + k]! * l[j * n + k]!;
      if (i !== j) {
        l[i * n + j] = s / l[j * n + j]!;
        continue;
      }
      if (!(s > 1e-10 * maxDiag)) return null;
      l[i * n + i] = Math.sqrt(s);
    }
  }
  return l;
}

/** 1.4826 times the median absolute value of a strided sample of the first `count` entries. */
function robustSigma(values: Float32Array, count: number): number {
  const stride = Math.max(1, Math.floor(count / SIGMA_SAMPLES));
  const sample = new Float32Array(Math.ceil(count / stride));
  let m = 0;
  for (let i = 0; i < count; i += stride) sample[m++] = Math.abs(values[i]!);
  if (m === 0) return 0;
  const sorted = sample.subarray(0, m).sort();
  return 1.4826 * sorted[m >> 1]!;
}

interface LevelState {
  hn: Homography;
  gain: number;
  offset: number;
  sigma: number;
}

/**
 * Sample the frame level through `hn` at every template pixel; returns the
 * residuals `frame - (gain * t + offset)` and which pixels landed inside.
 */
function residuals(
  frame: FloatImage,
  tpl: Template,
  st: LevelState,
  f: number,
  n: Norm,
  e: Float32Array,
  inside: Uint8Array
): number {
  const h = st.hn;
  const maxX = frame.width - 0.5;
  const maxY = frame.height - 0.5;
  let used = 0;
  for (let k = 0; k < tpl.count; k++) {
    const u = tpl.u[k]!;
    const v = tpl.v[k]!;
    const w = h[6] * u + h[7] * v + h[8];
    const x = (((h[0] * u + h[1] * v + h[2]) / w) * n.s + n.cx) / f;
    const y = (((h[3] * u + h[4] * v + h[5]) / w) * n.s + n.cy) / f;
    if (!(x >= 0.5 && x <= maxX && y >= 0.5 && y <= maxY)) {
      inside[k] = 0;
      continue;
    }
    inside[k] = 1;
    e[used++] = sampleBilinear(frame, x, y) - (st.gain * tpl.t[k]! + st.offset);
  }
  return used;
}

/**
 * One Gauss-Newton step: the weighted normal equations over the steepest
 * descent images [gain * dT/dp, T, 1]. Returns the update or null when
 * the system is singular (no texture).
 */
function step(
  tpl: Template,
  st: LevelState,
  e: Float32Array,
  inside: Uint8Array,
  params: number
): Float64Array | null {
  const n = params + 2;
  const a = new Float64Array(n * n);
  const b = new Float64Array(n);
  const sd = new Float64Array(n);
  const k = WEIGHT_CAP_K * Math.max(st.sigma, 0.1);
  let j = 0;
  for (let i = 0; i < tpl.count; i++) {
    if (!inside[i]) continue;
    const r = e[j++]!;
    const w = Math.abs(r) <= k ? 1 : k / Math.abs(r);
    const u = tpl.u[i]!;
    const v = tpl.v[i]!;
    const gu = st.gain * tpl.tu[i]!;
    const gv = st.gain * tpl.tv[i]!;
    sd[0] = gu * u;
    sd[1] = gu * v;
    sd[2] = gu;
    sd[3] = gv * u;
    sd[4] = gv * v;
    sd[5] = gv;
    if (params === 8) {
      const radial = gu * u + gv * v;
      sd[6] = -u * radial;
      sd[7] = -v * radial;
    }
    sd[params] = tpl.t[i]!;
    sd[params + 1] = 1;
    for (let p = 0; p < n; p++) {
      const wp = w * sd[p]!;
      b[p] = b[p]! + wp * r;
      for (let q = p; q < n; q++) a[p * n + q] = a[p * n + q]! + wp * sd[q]!;
    }
  }
  for (let p = 0; p < n; p++) {
    for (let q = 0; q < p; q++) a[p * n + q] = a[q * n + p]!;
  }
  return solveSpd(a, b, n);
}

/** Largest corner motion of the normalised update, in level pixels. */
function updateSize(
  d: Homography,
  n: Norm,
  f: number,
  w: number,
  h: number
): number {
  let worst = 0;
  for (const [x, y] of [
    [-w / 2, -h / 2],
    [w / 2, -h / 2],
    [-w / 2, h / 2],
    [w / 2, h / 2],
  ] as const) {
    const u = x / n.s;
    const v = y / n.s;
    const q = d[6] * u + d[7] * v + d[8];
    const du = (d[0] * u + d[1] * v + d[2]) / q - u;
    const dv = (d[3] * u + d[4] * v + d[5]) / q - v;
    worst = Math.max(worst, (Math.hypot(du, dv) * n.s) / f);
  }
  return worst;
}

/** The frame level resampled onto the reference level grid through `hn` (bilinear). */
function warpLevel(
  frame: FloatImage,
  ref: FloatImage,
  hn: Homography,
  f: number,
  n: Norm
): FloatImage {
  const out = createFloatImage(ref.width, ref.height, 1);
  for (let y = 0; y < ref.height; y++) {
    for (let x = 0; x < ref.width; x++) {
      const u = ((x + 0.5) * f - n.cx) / n.s;
      const v = ((y + 0.5) * f - n.cy) / n.s;
      const w = hn[6] * u + hn[7] * v + hn[8];
      const fx = (((hn[0] * u + hn[1] * v + hn[2]) / w) * n.s + n.cx) / f;
      const fy = (((hn[3] * u + hn[4] * v + hn[5]) / w) * n.s + n.cy) / f;
      out.data[y * ref.width + x] = sampleBilinear(frame, fx, fy);
    }
  }
  return out;
}

/**
 * Coarse shift on the coarsest level by phase correlation, so a seed a few
 * pixels off (several coarse pixels at full size) still starts the fit in
 * its basin. A weak peak leaves `hn` unchanged.
 */
function coarseShift(
  ref: FloatImage,
  frame: FloatImage,
  hn: Homography,
  f: number,
  n: Norm
): Homography {
  const size = largestPow2AtMost(Math.min(ref.width, ref.height));
  if (size < 8) return hn;
  const x0 = Math.floor((ref.width - size) / 2);
  const y0 = Math.floor((ref.height - size) / 2);
  const moving = cropImage(warpLevel(frame, ref, hn, f, n), x0, y0, size, size);
  const fixed = cropImage(ref, x0, y0, size, size);
  const pc = phaseCorrelate(fixed, moving);
  if (!(pc.bins > 0 && pc.peak >= 6 / Math.sqrt(pc.bins))) return hn;
  return multiplyHomography(
    hn,
    translationHomography((-pc.dx * f) / n.s, (-pc.dy * f) / n.s)
  );
}

/**
 * Gain and offset again, once the geometry is final: a line with capped-influence weights
 * through (reference, warped frame), on the level of factor `f`, the frame
 * warped with lanczos3 and both sides blurred (sigma 2 full-size pixels).
 * The bilinear sampling inside the fit damps fine contrast and so biases
 * its gain low (about 0.7 % on a fine texture); a sharp warp and the blur
 * remove that. Keeps `fallback` when the line is degenerate.
 */
function refitPhotometric(
  reference: FloatImage,
  frame: FloatImage,
  hn: Homography,
  n: Norm,
  f: number,
  fallback: { gain: number; offset: number; sigma: number }
): { gain: number; offset: number } {
  const blur = PHOTOMETRIC_BLUR / f;
  const warped = warpBand(
    frame,
    (x, y, out) => {
      const u = (x * f - n.cx) / n.s;
      const v = (y * f - n.cy) / n.s;
      const q = hn[6] * u + hn[7] * v + hn[8];
      out[0] = (((hn[0] * u + hn[1] * v + hn[2]) / q) * n.s + n.cx) / f;
      out[1] = (((hn[3] * u + hn[4] * v + hn[5]) / q) * n.s + n.cy) / f;
    },
    reference.width,
    0,
    reference.height
  ).image;
  const t = gaussianBlur(reference, blur);
  const i = gaussianBlur(warped, blur);
  const margin = Math.ceil(3 * blur) + 1;
  const w = reference.width;
  let gain = fallback.gain;
  let offset = fallback.offset;
  const k = WEIGHT_CAP_K * Math.max(fallback.sigma, 0.5);
  for (let pass = 0; pass < 3; pass++) {
    let sw = 0;
    let st = 0;
    let si = 0;
    let stt = 0;
    let sti = 0;
    for (let y = margin; y < reference.height - margin; y++) {
      for (let x = margin; x < w - margin; x++) {
        const inside = landsInside(hn, n, f, x, y);
        if (!inside) continue;
        const tv = t.data[y * w + x]!;
        const iv = i.data[y * w + x]!;
        const r = Math.abs(iv - gain * tv - offset);
        const wt = r <= k ? 1 : k / r;
        sw += wt;
        st += wt * tv;
        si += wt * iv;
        stt += wt * tv * tv;
        sti += wt * tv * iv;
      }
    }
    const det = sw * stt - st * st;
    if (!(sw > 0 && det > 1e-9 * sw * sw))
      return { gain: fallback.gain, offset: fallback.offset };
    gain = (sw * sti - st * si) / det;
    offset = (si - gain * st) / sw;
  }
  return { gain, offset };
}

/** True when level pixel (x, y) (level factor `f`) lands at least 3 blur radii inside the frame. */
function landsInside(
  hn: Homography,
  n: Norm,
  f: number,
  x: number,
  y: number
): boolean {
  const u = ((x + 0.5) * f - n.cx) / n.s;
  const v = ((y + 0.5) * f - n.cy) / n.s;
  const q = hn[6] * u + hn[7] * v + hn[8];
  const fx = ((hn[0] * u + hn[1] * v + hn[2]) / q) * n.s + n.cx;
  const fy = ((hn[3] * u + hn[4] * v + hn[5]) / q) * n.s + n.cy;
  const m = 3 * PHOTOMETRIC_BLUR + 1;
  return fx >= m && fy >= m && fx <= 2 * n.cx - m && fy <= 2 * n.cy - m;
}

function mean(data: Float32Array): number {
  let s = 0;
  for (let i = 0; i < data.length; i++) s += data[i]!;
  return s / data.length;
}

/**
 * Iterate one level; false when its first step already fails: too few
 * template pixels land inside the frame, or the normal equations hold no
 * texture to solve.
 */
function fitLevel(
  ref: FloatImage,
  frame: FloatImage,
  st: LevelState,
  f: number,
  n: Norm,
  params: number,
  iterations: number,
  stride: number
): boolean {
  const tpl = template(ref, f, n, stride);
  const e = new Float32Array(tpl.count);
  const inside = new Uint8Array(tpl.count);
  for (let it = 0; it < iterations; it++) {
    const used = residuals(frame, tpl, st, f, n, e, inside);
    if (used < (params + 2) * 4) return it > 0;
    st.sigma = robustSigma(e, used);
    const d = step(tpl, st, e, inside, params);
    if (!d || !d.every(Number.isFinite)) return it > 0;
    const dh: Homography = [
      1 + d[0]!,
      d[1]!,
      d[2]!,
      d[3]!,
      1 + d[4]!,
      d[5]!,
      params === 8 ? d[6]! : 0,
      params === 8 ? d[7]! : 0,
      1,
    ];
    const inv = invertHomography(dh);
    if (!inv) return it > 0;
    st.hn = multiplyHomography(st.hn, inv);
    st.gain += d[params]!;
    st.offset += d[params + 1]!;
    if (
      updateSize(dh, n, f, ref.width * f, ref.height * f) <
      (f === 1 ? STEP_DONE_PX : STEP_DONE_COARSE_PX)
    )
      break;
  }
  return true;
}

function assertPair(reference: FloatImage, frame: FloatImage): void {
  const ok =
    reference.width === frame.width &&
    reference.height === frame.height &&
    reference.channels === 1 &&
    frame.channels === 1;
  if (!ok) {
    throw new RangeError(
      `fitHomography: needs two one-channel images of one size, got ${reference.width}x${reference.height}x${reference.channels} and ${frame.width}x${frame.height}x${frame.channels}`
    );
  }
}

/**
 * Fit the homography from `reference` to `frame` (both one-channel luma of
 * one size). Coarse to fine: a phase-correlation shift on the coarsest
 * level, then an affine fit on levels with an edge below
 * `homographyFromSize` and a full homography above it. Returns the seed
 * with `method: 'seed'` when the coarsest level holds no texture, the gain
 * leaves [0.25, 4], or the result moves a corner by more than a quarter of
 * the shorter edge from the seed. Throws `RangeError` for images of
 * another size or channel count.
 */
export function fitHomography(
  reference: FloatImage,
  frame: FloatImage,
  options: HomographyFitOptions = {}
): HomographyFit {
  assertPair(reference, frame);
  const { seed, minSize, homographyFrom } = resolveFitOptions(options);
  const n: Norm = {
    s: Math.max(reference.width, reference.height) / 2,
    cx: reference.width / 2,
    cy: reference.height / 2,
  };
  const refs = pyramid(reference, minSize);
  const frames = pyramid(frame, minSize);
  const top = refs.length - 1;
  const fTop = 2 ** top;
  const hn0 = coarseShift(
    refs[top]!,
    frames[top]!,
    toNormalized(seed, n),
    fTop,
    n
  );
  const st: LevelState = {
    hn: hn0,
    gain: 1,
    offset: mean(frames[top]!.data) - mean(refs[top]!.data),
    sigma: 1,
  };
  const kept: HomographyFit = {
    refToFrame: seed,
    gain: 1,
    offset: 0,
    method: 'seed',
    residualSigma: 0,
  };
  for (let l = top; l >= 0; l--) {
    const ref = refs[l]!;
    const ok = fitLevel(
      ref,
      frames[l]!,
      st,
      2 ** l,
      n,
      Math.min(ref.width, ref.height) < homographyFrom ? 6 : 8,
      ITERATIONS[Math.min(l, ITERATIONS.length - 1)]!,
      sampleStride(ref)
    );
    if (!ok && l === top) return kept;
  }
  const refToFrame = fromNormalized(st.hn, n);
  if (isWild(refToFrame, st.gain, seed, reference)) return kept;
  // On the half-size level when there is one: as exact (both sides are
  // blurred anyway) at a quarter of the cost.
  const pl = Math.min(1, top);
  const photometric = refitPhotometric(
    refs[pl]!,
    frames[pl]!,
    st.hn,
    n,
    2 ** pl,
    st
  );
  return {
    refToFrame,
    gain: photometric.gain,
    offset: photometric.offset,
    method: 'image',
    residualSigma: st.sigma,
  };
}

function resolveFitOptions(options: HomographyFitOptions): {
  seed: Homography;
  minSize: number;
  homographyFrom: number;
} {
  return {
    seed: options.seed ?? IDENTITY_HOMOGRAPHY,
    minSize: Math.max(8, options.minLevelSize ?? 48),
    homographyFrom: options.homographyFromSize ?? 128,
  };
}

/** Sample every this-many rows and columns so a level uses about `MAX_SAMPLES` pixels. */
function sampleStride(img: FloatImage): number {
  return Math.max(
    1,
    Math.ceil(Math.sqrt((img.width * img.height) / MAX_SAMPLES))
  );
}

/** A fit to distrust: gain outside [0.25, 4], a non-finite entry, or a corner a quarter of the shorter edge from the seed. */
function isWild(
  refToFrame: Homography,
  gain: number,
  seed: Homography,
  reference: FloatImage
): boolean {
  if (!(gain >= 0.25 && gain <= 4)) return true;
  if (!refToFrame.every(Number.isFinite)) return true;
  const limit = 0.25 * Math.min(reference.width, reference.height);
  return cornerMove(refToFrame, seed, reference) > limit;
}

function cornerMove(a: Homography, b: Homography, img: FloatImage): number {
  let worst = 0;
  for (const [x, y] of [
    [0, 0],
    [img.width, 0],
    [0, img.height],
    [img.width, img.height],
  ] as const) {
    const wa = a[6] * x + a[7] * y + a[8];
    const wb = b[6] * x + b[7] * y + b[8];
    const dx =
      (a[0] * x + a[1] * y + a[2]) / wa - (b[0] * x + b[1] * y + b[2]) / wb;
    const dy =
      (a[3] * x + a[4] * y + a[5]) / wa - (b[3] * x + b[4] * y + b[5]) / wb;
    worst = Math.max(worst, Math.hypot(dx, dy));
  }
  return Number.isFinite(worst) ? worst : Infinity;
}
