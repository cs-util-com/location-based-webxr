/**
 * EXPERIMENTAL burst photo merge: image registration of one burst frame
 * against the reference. Phase correlation on a windowed centre crop finds
 * the translation to well under a pixel, seeded by the pose so a large
 * motion does not wrap around the window; a few Lucas-Kanade steps then
 * refine it to a small fraction of a pixel. The rotation is taken from the
 * seed, never estimated here.
 *
 * Sidecar: `burst-registration.ts.md`.
 */

import { fft2dInPlace, ifft2dInPlace, largestPow2AtMost } from '../fft2d.js';
import {
  createFloatImage,
  cropImage,
  sampleBilinear,
  type FloatImage,
} from './burst-image.js';
import {
  applyTransform,
  IDENTITY_TRANSFORM,
  invertTransform,
  type BurstTransform,
} from './burst-transform.js';

export interface PhaseCorrelation {
  /** Shift with moving(x) = fixed(x + d), in pixels. */
  readonly dx: number;
  readonly dy: number;
  /**
   * Height of the correlation peak, normalised by the number of frequency
   * bins used: about 1 for a clean whole-pixel match, lower for a sub-pixel
   * one (the peak spreads over its neighbours), near 0 for none.
   */
  readonly peak: number;
  /** Frequency bins used; unrelated images peak at about `3.5 / sqrt(bins)`. */
  readonly bins: number;
}

/**
 * Share of the Nyquist radius the correlation uses. Bins beyond it hold
 * little scene content in a camera frame (the image signal processor
 * low-passes it) but the same window leakage in both frames, which after
 * whitening pulls the peak towards zero shift.
 */
const BAND_LIMIT = 0.7;

/** Passes of {@link phaseCorrelate}: each re-correlates after undoing the shift found so far. */
const PASSES = 4;

function isPow2(n: number): boolean {
  return Number.isInteger(n) && n >= 2 && (n & (n - 1)) === 0;
}

function hann(n: number): Float64Array {
  const w = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / n);
  }
  return w;
}

/** Parabola vertex offset through three samples (left, centre, right), within [-0.5, 0.5]. */
function parabolicOffset(l: number, c: number, r: number): number {
  const denom = l - 2 * c + r;
  if (!(Math.abs(denom) > 1e-12)) return 0;
  const off = (0.5 * (l - r)) / denom;
  return Math.max(-0.5, Math.min(0.5, off));
}

type Spectrum = readonly [Float64Array, Float64Array];

/** Mean-removed, Hann-windowed spectrum of a window. */
function windowedSpectrum(
  data: ArrayLike<number>,
  w: number,
  h: number
): Spectrum {
  const n = w * h;
  const wx = hann(w);
  const wy = hann(h);
  let avg = 0;
  for (let i = 0; i < n; i++) avg += data[i]!;
  avg /= n;
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      re[i] = (data[i]! - avg) * wx[x]! * wy[y]!;
    }
  }
  fft2dInPlace(re, im, w, h);
  return [re, im];
}

/** Signed frequency of bin k of n, as a share of the Nyquist frequency. */
function signedFrequency(k: number, n: number): number {
  return (k > n / 2 ? k - n : k) / (n / 2);
}

/**
 * The whitened cross-power spectrum conj(A) * B / |conj(A) * B| inside the
 * band limit (zero outside it and where the magnitude vanishes), and the
 * number of bins set.
 */
function whitenedCrossPower(
  a: Spectrum,
  b: Spectrum,
  w: number,
  h: number
): { re: Float64Array; im: Float64Array; bins: number } {
  const n = w * h;
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  let bins = 0;
  for (let i = 0; i < n; i++) {
    const ux = signedFrequency(i % w, w);
    const uy = signedFrequency(Math.floor(i / w), h);
    if (Math.hypot(ux, uy) > BAND_LIMIT) continue;
    const cr = a[0][i]! * b[0][i]! + a[1][i]! * b[1][i]!;
    const ci = a[0][i]! * b[1][i]! - a[1][i]! * b[0][i]!;
    const mag = Math.hypot(cr, ci);
    if (!(mag > 1e-9)) continue;
    re[i] = cr / mag;
    im[i] = ci / mag;
    bins += 1;
  }
  return { re, im, bins };
}

/** One band-limited phase correlation pass between two spectra. */
function correlateSpectra(
  a: Spectrum,
  b: Spectrum,
  w: number,
  h: number
): PhaseCorrelation {
  const n = w * h;
  const { re, im, bins } = whitenedCrossPower(a, b, w, h);
  if (bins === 0) return { dx: 0, dy: 0, peak: 0, bins: 0 };
  ifft2dInPlace(re, im, w, h);
  let best = 0;
  for (let i = 1; i < n; i++) if (re[i]! > re[best]!) best = i;
  const px = best % w;
  const py = Math.floor(best / w);
  const at = (x: number, y: number) => re[((y + h) % h) * w + ((x + w) % w)]!;
  const c = at(px, py);
  const fx = px + parabolicOffset(at(px - 1, py), c, at(px + 1, py));
  const fy = py + parabolicOffset(at(px, py - 1), c, at(px, py + 1));
  const sx = fx > w / 2 ? fx - w : fx;
  const sy = fy > h / 2 ? fy - h : fy;
  // The peak sits at -d for moving(x) = fixed(x + d) (see the sidecar).
  return {
    dx: sx === 0 ? 0 : -sx,
    dy: sy === 0 ? 0 : -sy,
    peak: (c * n) / bins,
    bins,
  };
}

function assertWindows(fixed: FloatImage, moving: FloatImage): void {
  const { width: w, height: h } = fixed;
  const ok =
    isPow2(w) &&
    isPow2(h) &&
    sameSize(fixed, moving) &&
    fixed.channels === 1 &&
    moving.channels === 1;
  if (!ok) {
    throw new RangeError(
      `phaseCorrelate: needs two equal one-channel power-of-two windows, got ${w}x${h} and ${moving.width}x${moving.height}`
    );
  }
}

function sameSize(a: FloatImage, b: FloatImage): boolean {
  return a.width === b.width && a.height === b.height;
}

/** Both one channel and of one size. */
function sameLumaShape(a: FloatImage, b: FloatImage): boolean {
  return sameSize(a, b) && a.channels === 1 && b.channels === 1;
}

/** Write moving(x - d) into `out` (the window's size), bilinear. */
function shiftBack(
  moving: FloatImage,
  dx: number,
  dy: number,
  out: Float64Array
): void {
  const { width: w, height: h } = moving;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      out[y * w + x] = sampleBilinear(moving, x + 0.5 - dx, y + 0.5 - dy);
    }
  }
}

/**
 * Phase correlation of two equal power-of-two one-channel windows (Hann
 * windowed, band-limited). Returns the shift d with
 * moving(x) = fixed(x + d), wrapped to (-size/2, size/2], with a parabolic
 * sub-pixel fit, and the first pass's peak height. A fixed window biases a
 * single pass towards zero shift (by a fifth of the shift or more), so
 * later passes resample `moving` back by the shift found so far and add
 * the residual. Throws `RangeError` for windows that are not equal powers
 * of two or not one channel.
 */
export function phaseCorrelate(
  fixed: FloatImage,
  moving: FloatImage
): PhaseCorrelation {
  assertWindows(fixed, moving);
  const w = fixed.width;
  const h = fixed.height;
  const a = windowedSpectrum(fixed.data, w, h);
  const first = correlateSpectra(a, windowedSpectrum(moving.data, w, h), w, h);
  let dx = first.dx;
  let dy = first.dy;
  const back = new Float64Array(w * h);
  for (let pass = 1; pass < PASSES && first.bins > 0; pass++) {
    // moving(x - d) = fixed(x) once d is right; correlate the residual
    shiftBack(moving, dx, dy, back);
    const r = correlateSpectra(a, windowedSpectrum(back, w, h), w, h);
    dx += r.dx;
    dy += r.dy;
    if (Math.hypot(r.dx, r.dy) < 0.02) break;
  }
  return { dx, dy, peak: first.peak, bins: first.bins };
}

export interface RegistrationOptions {
  /**
   * Correlation window edge, finite and at least 8 (default 256, capped by
   * the image, rounded down to a power of two).
   */
  readonly windowSize?: number;
  /**
   * Peak below which the image match is not trusted (default
   * `6 / sqrt(bins)`, well above the peak of unrelated images).
   */
  readonly minPeak?: number;
  /** Lucas-Kanade iterations (default 10). */
  readonly lkIterations?: number;
}

export interface Registration {
  /** Frame to reference. */
  readonly transform: BurstTransform;
  /** `image`: registered; `seed`: weak peak, the seed kept; `none`: weak peak and no seed. */
  readonly method: 'image' | 'seed' | 'none';
  readonly peak: number;
  /** Reference mean over frame mean on the window: multiply the frame by it to match exposure. */
  readonly gain: number;
}

interface Window {
  readonly x0: number;
  readonly y0: number;
  readonly size: number;
}

function centreWindow(img: FloatImage, requested: number): Window {
  const size = Math.min(
    largestPow2AtMost(Math.max(2, Math.floor(requested))),
    largestPow2AtMost(Math.min(img.width, img.height))
  );
  return {
    x0: Math.floor((img.width - size) / 2),
    y0: Math.floor((img.height - size) / 2),
    size,
  };
}

/** The frame resampled onto the reference window through `frameToRef`. */
function warpWindow(
  frame: FloatImage,
  frameToRef: BurstTransform,
  win: Window
): FloatImage {
  const inv = invertTransform(frameToRef);
  const cx = frame.width / 2;
  const cy = frame.height / 2;
  const out = createFloatImage(win.size, win.size, 1);
  for (let y = 0; y < win.size; y++) {
    for (let x = 0; x < win.size; x++) {
      const [fx, fy] = applyTransform(
        inv,
        win.x0 + x + 0.5,
        win.y0 + y + 0.5,
        cx,
        cy
      );
      out.data[y * win.size + x] = sampleBilinear(frame, fx, fy);
    }
  }
  return out;
}

function mean(img: FloatImage): number {
  let s = 0;
  for (let i = 0; i < img.data.length; i++) s += img.data[i]!;
  return s / img.data.length;
}

/** The exposure ratio one burst can have; outside it the gain is 1. */
const MIN_GAIN = 0.5;
const MAX_GAIN = 2;

/**
 * Exposure gain of `frame` against `reference` over the centre window
 * after `frameToRef`: the reference mean over the warped frame mean, 1
 * when either mean is not positive or the ratio leaves [0.5, 2] (exposure
 * inside one burst does not swing further; a larger ratio is a failed
 * frame, and its gain would saturate the merge).
 */
export function exposureGain(
  reference: FloatImage,
  frame: FloatImage,
  frameToRef: BurstTransform,
  windowSize = 256
): number {
  assertWindowSize('exposureGain', windowSize);
  const win = centreWindow(reference, windowSize);
  const refMean = mean(
    cropImage(reference, win.x0, win.y0, win.size, win.size)
  );
  const frameMean = mean(warpWindow(frame, frameToRef, win));
  if (!(frameMean > 0) || !(refMean > 0)) return 1;
  const gain = refMean / frameMean;
  return gain >= MIN_GAIN && gain <= MAX_GAIN ? gain : 1;
}

/** Solve the 3x3 system m x = b by Cramer's rule; null when singular. */
function solve3(m: number[], b: number[]): number[] | null {
  const det = (a: number[]) =>
    a[0]! * (a[4]! * a[8]! - a[5]! * a[7]!) -
    a[1]! * (a[3]! * a[8]! - a[5]! * a[6]!) +
    a[2]! * (a[3]! * a[7]! - a[4]! * a[6]!);
  const d = det(m);
  if (!(Math.abs(d) > 1e-12)) return null;
  const out: number[] = [];
  for (let c = 0; c < 3; c++) {
    const mc = m.slice();
    for (let r = 0; r < 3; r++) mc[r * 3 + c] = b[r]!;
    out.push(det(mc) / d);
  }
  return out;
}

/**
 * Lucas-Kanade refinement of the translation on the window, gradients from
 * the reference, the frame scaled by its exposure gain and a brightness
 * offset solved alongside. Returns `start` unchanged when the system is
 * singular or the result runs more than 2 px off. `windowSize` is the
 * requested edge that `win` came from: on an image under 8 px `win` is
 * smaller than 8, which `exposureGain` refuses.
 */
function refineTranslation(
  reference: FloatImage,
  frame: FloatImage,
  start: BurstTransform,
  win: Window,
  windowSize: number,
  iterations: number
): BurstTransform {
  const margin = 2;
  const w = reference.width;
  const cx = frame.width / 2;
  const cy = frame.height / 2;
  let t = start;
  for (let it = 0; it < iterations; it++) {
    const gain = exposureGain(reference, frame, t, windowSize);
    const inv = invertTransform(t);
    let gxx = 0;
    let gxy = 0;
    let gyy = 0;
    let gx = 0;
    let gy = 0;
    let n = 0;
    let bx = 0;
    let by = 0;
    let be = 0;
    for (let y = win.y0 + margin; y < win.y0 + win.size - margin; y++) {
      for (let x = win.x0 + margin; x < win.x0 + win.size - margin; x++) {
        const i = y * w + x;
        const ix = 0.5 * (reference.data[i + 1]! - reference.data[i - 1]!);
        const iy = 0.5 * (reference.data[i + w]! - reference.data[i - w]!);
        const [fx, fy] = applyTransform(inv, x + 0.5, y + 0.5, cx, cy);
        const e = gain * sampleBilinear(frame, fx, fy) - reference.data[i]!;
        gxx += ix * ix;
        gxy += ix * iy;
        gyy += iy * iy;
        gx += ix;
        gy += iy;
        n += 1;
        bx += ix * e;
        by += iy * e;
        be += e;
      }
    }
    const step = solve3([gxx, gxy, gx, gxy, gyy, gy, gx, gy, n], [bx, by, be]);
    if (!step || !Number.isFinite(step[0]!) || !Number.isFinite(step[1]!)) {
      return start;
    }
    t = {
      dx: t.dx + step[0]!,
      dy: t.dy + step[1]!,
      rotationRad: t.rotationRad,
    };
    if (Math.hypot(t.dx - start.dx, t.dy - start.dy) > 2) return start;
    if (Math.hypot(step[0]!, step[1]!) < 1e-3) break;
  }
  return t;
}

function assertWindowSize(caller: string, windowSize: number): void {
  if (!(Number.isFinite(windowSize) && windowSize >= 8)) {
    throw new RangeError(
      `${caller}: windowSize must be finite and at least 8, got ${windowSize}`
    );
  }
}

/**
 * Register `frame` against `reference` (both one channel, same size). The
 * seed (frame to reference, from the poses) pre-warps the frame; phase
 * correlation finds the residual translation, Lucas-Kanade refines it.
 * Below `minPeak` the seed is kept (`method: 'seed'`), or the identity
 * without one (`'none'`).
 */
export function registerFrame(
  reference: FloatImage,
  frame: FloatImage,
  seed: BurstTransform | null,
  options: RegistrationOptions = {}
): Registration {
  if (!sameLumaShape(reference, frame)) {
    throw new RangeError(
      'registerFrame: reference and frame must be one-channel images of one size'
    );
  }
  const windowSize = options.windowSize ?? 256;
  assertWindowSize('registerFrame', windowSize);
  const iterations = options.lkIterations ?? 10;
  const start = seed ?? IDENTITY_TRANSFORM;
  const win = centreWindow(reference, windowSize);
  const refWin = cropImage(reference, win.x0, win.y0, win.size, win.size);
  const pc = phaseCorrelate(refWin, warpWindow(frame, start, win));
  const minPeak = options.minPeak ?? 6 / Math.sqrt(Math.max(1, pc.bins));
  if (!(pc.peak >= minPeak)) {
    return {
      transform: start,
      method: seed ? 'seed' : 'none',
      peak: pc.peak,
      gain: exposureGain(reference, frame, start, windowSize),
    };
  }
  const coarse: BurstTransform = {
    dx: start.dx + pc.dx,
    dy: start.dy + pc.dy,
    rotationRad: start.rotationRad,
  };
  const refined = refineTranslation(
    reference,
    frame,
    coarse,
    win,
    windowSize,
    iterations
  );
  return {
    transform: refined,
    method: 'image',
    peak: pc.peak,
    gain: exposureGain(reference, frame, refined, windowSize),
  };
}
