/**
 * EXPERIMENTAL burst photo merge: the residual flow left after the
 * homography (parallax, rolling shutter, lens breathing), measured per tile
 * by translational Lucas-Kanade and interpolated between tile centres.
 * Untrustworthy tiles (weak texture, a shift beyond the limit, no
 * convergence, a residual far above the others') are filled from their
 * neighbours. Sidecar: `burst-tile-flow.ts.md`.
 */

import {
  gaussianBlur,
  sampleBilinear,
  type FloatImage,
} from './burst-image.js';
import type { Homography } from './burst-homography.js';

/**
 * Residual flow on a grid of tiles: the frame point for reference point p
 * is `refToFrame(p + d(p))`, `d` interpolated between tile centres.
 */
export interface FlowField {
  readonly width: number;
  readonly height: number;
  readonly cols: number;
  readonly rows: number;
  /** Per tile, row-major, reference pixels. */
  readonly dx: Float32Array;
  readonly dy: Float32Array;
  /** 1 where the tile's own measurement was kept, 0 where it was filled from neighbours. */
  readonly measured: Uint8Array;
}

export interface TileFlowOptions {
  /** Nominal tile edge (default 64); tiles split the image evenly. */
  readonly tileSize?: number;
  /** Largest residual shift trusted, px (default 3). */
  readonly maxShift?: number;
  /**
   * Smallest eigenvalue of the tile's gradient structure tensor, per pixel,
   * grey levels squared (default 8): below it the tile is too flat to measure.
   */
  readonly minTexture?: number;
}

const ITERATIONS = 20;
const CONVERGED_PX = 0.005;
/** The coarse stage only has to land in the fine stage's basin. */
const COARSE_CONVERGED_PX = 0.05;
/** Blur of the coarse stage, which widens the capture range to the maximum shift. */
const COARSE_SIGMA = 1.5;
/** Tiles with more pixels than this sample every second row and column. */
const TILE_SAMPLES = 2048;
/** A tile whose residual exceeds this many times the median tile residual is rejected. */
const RESIDUAL_RATIO = 2;

interface Tile {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
  /** Sample every `step`-th row and column: a 64 px tile uses about 1000 pixels. */
  readonly step: number;
}

function tileOf(
  ref: FloatImage,
  cols: number,
  rows: number,
  c: number,
  r: number
): Tile {
  const x0 = Math.max(1, Math.round((c * ref.width) / cols));
  const y0 = Math.max(1, Math.round((r * ref.height) / rows));
  const x1 = Math.min(ref.width - 1, Math.round(((c + 1) * ref.width) / cols));
  const y1 = Math.min(
    ref.height - 1,
    Math.round(((r + 1) * ref.height) / rows)
  );
  const step = (x1 - x0) * (y1 - y0) > TILE_SAMPLES ? 2 : 1;
  return { x0, y0, x1, y1, step };
}

/**
 * Smallest eigenvalue of the per-pixel structure tensor of `ref` over the
 * tile's inner pixels (their gradients read only the tile itself, so a
 * flat tile next to texture stays flat).
 */
function minEigen(ref: FloatImage, t: Tile, gain: number): number {
  const w = ref.width;
  const d = ref.data;
  let xx = 0;
  let xy = 0;
  let yy = 0;
  let n = 0;
  for (let y = t.y0 + 1; y < t.y1 - 1; y += t.step) {
    for (let x = t.x0 + 1; x < t.x1 - 1; x += t.step) {
      const i = y * w + x;
      const gx = 0.5 * gain * (d[i + 1]! - d[i - 1]!);
      const gy = 0.5 * gain * (d[i + w]! - d[i - w]!);
      xx += gx * gx;
      xy += gx * gy;
      yy += gy * gy;
      n += 1;
    }
  }
  if (n === 0) return 0;
  const tr = (xx + yy) / n;
  const det = (xx * yy - xy * xy) / (n * n);
  return tr / 2 - Math.sqrt(Math.max(0, (tr * tr) / 4 - det));
}

interface TileResult {
  dx: number;
  dy: number;
  converged: boolean;
  rms: number;
}

/**
 * Translational LK with a local offset on one tile: minimise
 * sum (frame(H(p + d)) - gain * ref(p) - offset)^2 over d and offset,
 * Jacobian `gain * grad ref` (the inverse form: fixed per tile).
 */
function lkTile(
  ref: FloatImage,
  frame: FloatImage,
  h: Homography,
  t: Tile,
  gain: number,
  offset: number,
  start: readonly [number, number],
  doneAt: number
): TileResult {
  const w = ref.width;
  const d = ref.data;
  let a00 = 0,
    a01 = 0,
    a02 = 0,
    a11 = 0,
    a12 = 0,
    a22 = 0;
  for (let y = t.y0; y < t.y1; y += t.step) {
    for (let x = t.x0; x < t.x1; x += t.step) {
      const i = y * w + x;
      const gx = 0.5 * gain * (d[i + 1]! - d[i - 1]!);
      const gy = 0.5 * gain * (d[i + w]! - d[i - w]!);
      a00 += gx * gx;
      a01 += gx * gy;
      a02 += gx;
      a11 += gy * gy;
      a12 += gy;
      a22 += 1;
    }
  }
  // 3 x 3 inverse by cofactors.
  const c00 = a11 * a22 - a12 * a12;
  const c01 = a02 * a12 - a01 * a22;
  const c02 = a01 * a12 - a02 * a11;
  const c11 = a00 * a22 - a02 * a02;
  const c12 = a01 * a02 - a00 * a12;
  const c22 = a00 * a11 - a01 * a01;
  const det = a00 * c00 + a01 * c01 + a02 * c02;
  let dx = start[0];
  let dy = start[1];
  let local = offset;
  let converged = false;
  let rms = Infinity;
  if (!(Math.abs(det) > 0)) return { dx, dy, converged, rms };
  for (let it = 0; it < ITERATIONS; it++) {
    let b0 = 0,
      b1 = 0,
      b2 = 0,
      se = 0,
      n = 0;
    for (let y = t.y0; y < t.y1; y += t.step) {
      for (let x = t.x0; x < t.x1; x += t.step) {
        const i = y * w + x;
        const px = x + 0.5 + dx;
        const py = y + 0.5 + dy;
        const q = h[6] * px + h[7] * py + h[8];
        const fx = (h[0] * px + h[1] * py + h[2]) / q;
        const fy = (h[3] * px + h[4] * py + h[5]) / q;
        const e = sampleBilinear(frame, fx, fy) - gain * d[i]! - local;
        const gx = 0.5 * gain * (d[i + 1]! - d[i - 1]!);
        const gy = 0.5 * gain * (d[i + w]! - d[i - w]!);
        b0 += gx * e;
        b1 += gy * e;
        b2 += e;
        se += e * e;
        n += 1;
      }
    }
    rms = Math.sqrt(se / Math.max(1, n));
    const sx = (c00 * b0 + c01 * b1 + c02 * b2) / det;
    const sy = (c01 * b0 + c11 * b1 + c12 * b2) / det;
    const so = (c02 * b0 + c12 * b1 + c22 * b2) / det;
    dx -= sx;
    dy -= sy;
    local += so;
    if (!(Number.isFinite(dx) && Number.isFinite(dy)))
      return { dx: 0, dy: 0, converged: false, rms };
    if (Math.hypot(sx, sy) < doneAt) {
      converged = true;
      break;
    }
  }
  return { dx, dy, converged, rms };
}

/** Mean of the known 8-neighbours of tile (r, c) into `out`; returns how many there were. */
function neighbourMean(
  dx: Float32Array,
  dy: Float32Array,
  known: Uint8Array,
  cols: number,
  rows: number,
  r: number,
  c: number,
  out: Float64Array
): number {
  let sx = 0;
  let sy = 0;
  let n = 0;
  const r1 = Math.min(rows - 1, r + 1);
  const c1 = Math.min(cols - 1, c + 1);
  for (let rr = Math.max(0, r - 1); rr <= r1; rr++) {
    for (let cc = Math.max(0, c - 1); cc <= c1; cc++) {
      const j = rr * cols + cc;
      if (!known[j]) continue;
      sx += dx[j]!;
      sy += dy[j]!;
      n += 1;
    }
  }
  out[0] = sx / n;
  out[1] = sy / n;
  return n;
}

/** Fill unmeasured tiles with the mean of their filled 8-neighbours, ring by ring; all zero when none was measured. */
function fillTiles(
  dx: Float32Array,
  dy: Float32Array,
  measured: Uint8Array,
  cols: number,
  rows: number
): void {
  const known = Uint8Array.from(measured);
  if (!known.includes(1)) {
    dx.fill(0);
    dy.fill(0);
    return;
  }
  const mean = new Float64Array(2);
  for (let open = true; open;) {
    const next = Uint8Array.from(known);
    open = false;
    for (let i = 0; i < cols * rows; i++) {
      if (known[i]) continue;
      const r = Math.floor(i / cols);
      if (neighbourMean(dx, dy, known, cols, rows, r, i - r * cols, mean) > 0) {
        dx[i] = mean[0]!;
        dy[i] = mean[1]!;
        next[i] = 1;
      } else {
        open = true;
      }
    }
    known.set(next);
  }
}

/** The reference side of the flow, prepared once and shared by every frame of a burst. */
export interface FlowReference {
  readonly luma: FloatImage;
  /** `luma` blurred for the coarse stage. */
  readonly blurred: FloatImage;
}

export function prepareFlowReference(luma: FloatImage): FlowReference {
  return { luma, blurred: gaussianBlur(luma, COARSE_SIGMA) };
}

/**
 * Residual flow of `frame` against `reference` (one-channel luma of one
 * size) after `refToFrame` and the photometric fit `frame = gain * ref +
 * offset`. Each tile runs LK on blurred images first (capture range), then
 * on the originals. A tile is rejected when its texture is weak, its LK
 * does not converge, its shift exceeds `maxShift`, or its residual exceeds
 * twice the median tile residual; rejected tiles are filled from their
 * neighbours. `reference` may be a `prepareFlowReference` result, which
 * saves its blur when a burst flows many frames against one reference.
 */
export function estimateTileFlow(
  referenceOrPrepared: FloatImage | FlowReference,
  frame: FloatImage,
  refToFrame: Homography,
  photometric: { readonly gain: number; readonly offset: number },
  options: TileFlowOptions = {}
): FlowField {
  const prepared =
    'blurred' in referenceOrPrepared
      ? referenceOrPrepared
      : prepareFlowReference(referenceOrPrepared);
  const reference = prepared.luma;
  const opts = resolveFlowOptions(options);
  const cols = Math.max(1, Math.round(reference.width / opts.tileSize));
  const rows = Math.max(1, Math.round(reference.height / opts.tileSize));
  const n = cols * rows;
  const dx = new Float32Array(n);
  const dy = new Float32Array(n);
  const measured = new Uint8Array(n);
  const rms = new Float64Array(n).fill(Infinity);
  const frameBlur = gaussianBlur(frame, COARSE_SIGMA);
  for (let i = 0; i < n; i++) {
    const r = Math.floor(i / cols);
    const t = tileOf(reference, cols, rows, i - r * cols, r);
    const fine = measureTile(
      prepared,
      frame,
      frameBlur,
      refToFrame,
      t,
      photometric,
      opts
    );
    if (!fine) continue;
    dx[i] = fine.dx;
    dy[i] = fine.dy;
    rms[i] = fine.rms;
    measured[i] = 1;
  }
  rejectOutliers(rms, measured);
  fillTiles(dx, dy, measured, cols, rows);
  return {
    width: reference.width,
    height: reference.height,
    cols,
    rows,
    dx,
    dy,
    measured,
  };
}

function resolveFlowOptions(
  options: TileFlowOptions
): Required<TileFlowOptions> {
  return {
    tileSize: options.tileSize ?? 64,
    maxShift: options.maxShift ?? 3,
    minTexture: options.minTexture ?? 8,
  };
}

/** One tile's shift: coarse then fine LK; null when the tile is too small, too flat, not converged or moved too far. */
function measureTile(
  prepared: FlowReference,
  frame: FloatImage,
  frameBlur: FloatImage,
  refToFrame: Homography,
  t: Tile,
  photometric: { readonly gain: number; readonly offset: number },
  opts: Required<TileFlowOptions>
): TileResult | null {
  const { gain, offset } = photometric;
  if (t.x1 - t.x0 < 4 || t.y1 - t.y0 < 4) return null;
  if (!(minEigen(prepared.luma, t, gain) >= opts.minTexture)) return null;
  const coarse = lkTile(
    prepared.blurred,
    frameBlur,
    refToFrame,
    t,
    gain,
    offset,
    [0, 0],
    COARSE_CONVERGED_PX
  );
  const fine = lkTile(
    prepared.luma,
    frame,
    refToFrame,
    t,
    gain,
    offset,
    [coarse.dx, coarse.dy],
    CONVERGED_PX
  );
  const near = Math.hypot(fine.dx, fine.dy) <= opts.maxShift;
  return fine.converged && near ? fine : null;
}

/** Unmark the tiles whose residual exceeds twice the median tile residual plus one grey level. */
function rejectOutliers(rms: Float64Array, measured: Uint8Array): void {
  const kept = Array.from(rms)
    .filter(Number.isFinite)
    .sort((a, b) => a - b);
  if (kept.length === 0) return;
  const limit = RESIDUAL_RATIO * kept[kept.length >> 1]! + 1;
  for (let i = 0; i < rms.length; i++) {
    if (rms[i]! > limit) measured[i] = 0;
  }
}

/** The flow at reference point (x, y): bilinear between tile centres, held constant beyond the outer centres. */
export function sampleFlow(
  field: FlowField,
  x: number,
  y: number,
  out: Float64Array
): void {
  const { cols, rows } = field;
  let u = (x * cols) / field.width - 0.5;
  let v = (y * rows) / field.height - 0.5;
  u = u < 0 ? 0 : u > cols - 1 ? cols - 1 : u;
  v = v < 0 ? 0 : v > rows - 1 ? rows - 1 : v;
  const c0 = Math.floor(u);
  const r0 = Math.floor(v);
  const c1 = Math.min(cols - 1, c0 + 1);
  const r1 = Math.min(rows - 1, r0 + 1);
  const fu = u - c0;
  const fv = v - r0;
  const i00 = r0 * cols + c0;
  const i01 = r0 * cols + c1;
  const i10 = r1 * cols + c0;
  const i11 = r1 * cols + c1;
  out[0] =
    (field.dx[i00]! * (1 - fu) + field.dx[i01]! * fu) * (1 - fv) +
    (field.dx[i10]! * (1 - fu) + field.dx[i11]! * fu) * fv;
  out[1] =
    (field.dy[i00]! * (1 - fu) + field.dy[i01]! * fu) * (1 - fv) +
    (field.dy[i10]! * (1 - fu) + field.dy[i11]! * fu) * fv;
}
