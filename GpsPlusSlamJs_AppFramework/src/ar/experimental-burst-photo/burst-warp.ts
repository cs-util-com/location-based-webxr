/**
 * EXPERIMENTAL burst photo merge: resampling a burst frame onto the
 * reference grid with a lanczos3 kernel, at 1x, for the direct per-pixel
 * merge. A bilinear resample blurs a half-pixel-shifted edge by about a
 * fifth; lanczos3 keeps it within a few percent. Sidecar: `burst-warp.ts.md`.
 */

import { createFloatImage, type FloatImage } from './burst-image.js';
import type { Homography } from './burst-homography.js';

/** Writes the frame point for reference point (x, y) into `out[0]`, `out[1]`. */
export type PointMap = (x: number, y: number, out: Float64Array) => void;

export interface WarpResult {
  readonly image: FloatImage;
  /** 1 where the mapped point lies inside the frame's border (the outer half pixel included), 0 where the sample is missing. */
  readonly valid: Uint8Array;
}

const RADIUS = 3;
/** Kernel table entries per unit of distance. */
const LUT_STEPS = 1024;

function lanczos3Exact(x: number): number {
  const a = Math.abs(x);
  if (a < 1e-9) return 1;
  if (a >= RADIUS) return 0;
  const px = Math.PI * a;
  return (RADIUS * Math.sin(px) * Math.sin(px / RADIUS)) / (px * px);
}

const LUT = (() => {
  const t = new Float32Array(RADIUS * LUT_STEPS + 2);
  for (let i = 0; i < t.length; i++) t[i] = lanczos3Exact(i / LUT_STEPS);
  return t;
})();

/** The lanczos3 kernel `sinc(x) sinc(x / 3)` on |x| < 3, 0 beyond. */
export function lanczos3(x: number): number {
  return lanczos3Exact(x);
}

function lut(x: number): number {
  const a = Math.abs(x) * LUT_STEPS;
  const i = Math.floor(a);
  if (i >= RADIUS * LUT_STEPS) return 0;
  const f = a - i;
  return LUT[i]! + f * (LUT[i + 1]! - LUT[i]!);
}

/**
 * One lanczos3 sample of `channel` at the continuous point (x, y), pixel
 * centres at `i + 0.5`, weights normalised, taps beyond the border
 * repeating the edge pixel. For sparse reads (edge profiles); a whole
 * grid goes through `warpBand`.
 */
export function sampleLanczos3(
  img: FloatImage,
  x: number,
  y: number,
  channel = 0
): number {
  const { width: w, height: h, channels: c, data } = img;
  const u = x - 0.5;
  const v = y - 0.5;
  const bx = Math.floor(u);
  const by = Math.floor(v);
  let sum = 0;
  let sw = 0;
  for (let j = -RADIUS + 1; j <= RADIUS; j++) {
    const wy = lut(v - by - j);
    const yi = Math.min(h - 1, Math.max(0, by + j));
    for (let k = -RADIUS + 1; k <= RADIUS; k++) {
      const wgt = wy * lut(u - bx - k);
      const xi = Math.min(w - 1, Math.max(0, bx + k));
      sum += wgt * data[(yi * w + xi) * c + channel]!;
      sw += wgt;
    }
  }
  return sum / sw;
}

/** The 6 x 6 lanczos3 taps of one sample point: weights and clamped element offsets. */
interface Taps {
  readonly wx: Float64Array;
  readonly wy: Float64Array;
  /** Element offset of each column tap (`x * channels`). */
  readonly ix: Int32Array;
  /** Element offset of each row tap (`y * width * channels`). */
  readonly iy: Int32Array;
}

const TAPS = 2 * RADIUS;

const clampIndex = (i: number, n: number): number =>
  i < 0 ? 0 : i >= n ? n - 1 : i;

/** Fill `t` for the frame point (px, py); returns 1 / (sum wx * sum wy). */
function fillTaps(
  t: Taps,
  px: number,
  py: number,
  fw: number,
  fh: number,
  c: number
): number {
  const u = px - 0.5;
  const v = py - 0.5;
  const bx = Math.floor(u);
  const by = Math.floor(v);
  const tx = u - bx;
  const ty = v - by;
  let sx = 0;
  let sy = 0;
  for (let k = 0; k < TAPS; k++) {
    const d = k - RADIUS + 1;
    // Nearest table entry: 1 / 1024 px steps, far below what the kernel resolves.
    const wxk = LUT[(Math.abs(tx - d) * LUT_STEPS + 0.5) | 0]!;
    const wyk = LUT[(Math.abs(ty - d) * LUT_STEPS + 0.5) | 0]!;
    t.wx[k] = wxk;
    t.wy[k] = wyk;
    sx += wxk;
    sy += wyk;
    t.ix[k] = clampIndex(bx + d, fw) * c;
    t.iy[k] = clampIndex(by + d, fh) * fw * c;
  }
  return 1 / (sx * sy);
}

/** Writes the weighted sample at output pixel `o` from the filled taps. */
type TapWriter = (
  data: Float32Array,
  t: Taps,
  out: Float32Array,
  o: number,
  norm: number
) => void;

const writeRgb: TapWriter = (data, t, out, o, norm) => {
  let r = 0;
  let g = 0;
  let b = 0;
  for (let j = 0; j < TAPS; j++) {
    const row = t.iy[j]!;
    let hr = 0;
    let hg = 0;
    let hb = 0;
    for (let k = 0; k < TAPS; k++) {
      const w = t.wx[k]!;
      const i = row + t.ix[k]!;
      hr += w * data[i]!;
      hg += w * data[i + 1]!;
      hb += w * data[i + 2]!;
    }
    const wj = t.wy[j]!;
    r += wj * hr;
    g += wj * hg;
    b += wj * hb;
  }
  out[o * 3] = r * norm;
  out[o * 3 + 1] = g * norm;
  out[o * 3 + 2] = b * norm;
};

const writeGrey: TapWriter = (data, t, out, o, norm) => {
  let a = 0;
  for (let j = 0; j < TAPS; j++) {
    const row = t.iy[j]!;
    let h = 0;
    for (let k = 0; k < TAPS; k++) h += t.wx[k]! * data[row + t.ix[k]!]!;
    a += t.wy[j]! * h;
  }
  out[o] = a * norm;
};

function writerFor(c: number): TapWriter {
  if (c === 3) return writeRgb;
  if (c === 1) return writeGrey;
  const acc = new Float64Array(c);
  return (data, t, out, o, norm) => {
    acc.fill(0);
    for (let j = 0; j < TAPS; j++) {
      const wj = t.wy[j]!;
      for (let k = 0; k < TAPS; k++) {
        const w = wj * t.wx[k]!;
        const base = t.iy[j]! + t.ix[k]!;
        for (let ch = 0; ch < c; ch++)
          acc[ch] = acc[ch]! + w * data[base + ch]!;
      }
    }
    for (let ch = 0; ch < c; ch++) out[o * c + ch] = acc[ch]! * norm;
  };
}

/**
 * Inside the frame's border. The outer half pixel, between the border and
 * the outer pixel centres, counts as present: its taps repeat the edge
 * pixel, a nearest-pixel guess at most half a pixel out. Marking it
 * missing would drop whole border rows for registration shifts of a
 * hundredth of a pixel.
 */
const insideFrame = (px: number, py: number, fw: number, fh: number) =>
  px >= 0 && px <= fw && py >= 0 && py <= fh;

const finitePoint = (px: number, py: number) =>
  Number.isFinite(px) && Number.isFinite(py);

/**
 * Resample the rows `y0` to `y1` (exclusive) of a `width`-wide reference
 * grid from `frame`: reference pixel centre (x + 0.5, y + 0.5) takes the
 * lanczos3 sample at `map(x + 0.5, y + 0.5)`. Weights are normalised to
 * sum 1, taps beyond the border repeat the edge pixel, and a sample whose
 * point lies outside the frame's border is marked invalid (its value is
 * still written, from the clamped taps). A point in the outer half pixel
 * is valid and reads partly repeated edge pixels.
 */
export function warpBand(
  frame: FloatImage,
  map: PointMap,
  width: number,
  y0: number,
  y1: number
): WarpResult {
  const { width: fw, height: fh, channels: c, data } = frame;
  const rows = y1 - y0;
  const image = createFloatImage(width, rows, c);
  const valid = new Uint8Array(width * rows);
  const p = new Float64Array(2);
  const taps: Taps = {
    wx: new Float64Array(TAPS),
    wy: new Float64Array(TAPS),
    ix: new Int32Array(TAPS),
    iy: new Int32Array(TAPS),
  };
  const write = writerFor(c);
  for (let y = y0; y < y1; y++) {
    for (let x = 0; x < width; x++) {
      map(x + 0.5, y + 0.5, p);
      const px = p[0]!;
      const py = p[1]!;
      const o = (y - y0) * width + x;
      const inside = insideFrame(px, py, fw, fh);
      valid[o] = inside ? 1 : 0;
      if (!inside && !finitePoint(px, py)) continue;
      write(data, taps, image.data, o, fillTaps(taps, px, py, fw, fh, c));
    }
  }
  return { image, valid };
}

/** The whole frame resampled onto a reference grid of its own size through `refToFrame`. */
export function warpByHomography(
  frame: FloatImage,
  refToFrame: Homography
): WarpResult {
  const h = refToFrame;
  return warpBand(
    frame,
    (x, y, out) => {
      const w = h[6] * x + h[7] * y + h[8];
      out[0] = (h[0] * x + h[1] * y + h[2]) / w;
      out[1] = (h[3] * x + h[4] * y + h[5]) / w;
    },
    frame.width,
    0,
    frame.height
  );
}
