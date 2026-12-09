/**
 * EXPERIMENTAL burst photo merge: the quality numbers the lab reports in
 * place of the Laplacian variance, which rose with noise as well as with
 * sharpness and so could not tell a sharper merge from a noisier one.
 *
 * - Noise: the flat-patch standard deviation (about a fitted plane) on the
 *   flattest blocks of the image, measured on the same blocks in the
 *   single frame and the merge.
 * - Sharpness: the 10-90 % rise width of a blurred step fitted along the
 *   gradient at strong edge sites, compared pairwise between the two images.
 *
 * Sidecar: `burst-quality.ts.md`.
 */

import { gaussianBlur, type FloatImage } from './burst-image.js';
import { interpolatingMedian } from '../../utils/median.js';
import { sampleLanczos3 } from './burst-warp.js';

/** Edge of the square blocks the noise and the edge sites are chosen in. */
const QUALITY_BLOCK = 16;
/** Share of blocks, the flattest, that the noise is read on. */
const FLAT_SHARE = 0.25;
/** Blur before ranking blocks by structure, so the noise itself does not rank them. */
const RANK_BLUR = 2;
/** Edge sites kept, the strongest: enough for a stable median, and the fit per site is not free. */
const MAX_SITES = 256;
/** Smallest Sobel magnitude of an edge site (about 6 grey levels per pixel). */
const MIN_SOBEL = 48;
/** Smallest plateau contrast of a measured edge, grey levels. */
const MIN_CONTRAST = 30;
/** Profile half length and step along the gradient, px. */
const PROFILE_HALF = 6;
const PROFILE_STEP = 0.25;
/** Plateaus are read at |t| >= this, px. */
const PLATEAU_FROM = 4;
/** Parallel profile lines on each side of the site, 1 px apart along the edge. */
const LINES_HALF = 2;
/** Widths above this are not an edge but a gradient, px. */
const MAX_WIDTH = 8;

/** An edge site: a pixel centre and the unit gradient direction (dark to bright). */
export interface EdgeSite {
  readonly x: number;
  readonly y: number;
  readonly nx: number;
  readonly ny: number;
  /** Sobel magnitude at the site. */
  readonly strength: number;
}

/** Median of the paired 10-90 % widths in two images, px; NaN with no pair. */
export interface EdgeWidths {
  readonly first: number;
  readonly second: number;
  /** Sites measured in both images. */
  readonly pairs: number;
  /**
   * Sites measured in the first image but not in the second: there the
   * second no longer holds one blurred step (a ghost or a misregistered
   * frame doubles an edge, a strong blur flattens it).
   */
  readonly lost: number;
}

function assertLuma(img: FloatImage, who: string): void {
  if (img.channels !== 1)
    throw new RangeError(
      `${who}: needs one-channel luma, got ${img.channels} channels`
    );
}

/** Blocks and sites of one image index the other only when both share a size. */
function assertSameSize(a: FloatImage, b: FloatImage, who: string): void {
  if (a.width !== b.width || a.height !== b.height)
    throw new RangeError(
      `${who}: needs two images of one size, got ${a.width} x ${a.height} and ${b.width} x ${b.height}`
    );
}

/**
 * The flattest quarter of the 16 x 16 blocks (at least one), as block
 * indices `by * cols + bx`, ranked by the mean squared gradient of the
 * image blurred with sigma 2 (blurring keeps the noise from ranking them).
 */
export function selectFlatBlocks(luma: FloatImage): number[] {
  assertLuma(luma, 'selectFlatBlocks');
  const cols = Math.floor(luma.width / QUALITY_BLOCK);
  const rows = Math.floor(luma.height / QUALITY_BLOCK);
  if (cols === 0 || rows === 0) return [];
  const blur = gaussianBlur(luma, RANK_BLUR);
  const energy: { i: number; e: number }[] = [];
  for (let by = 0; by < rows; by++) {
    for (let bx = 0; bx < cols; bx++) {
      energy.push({ i: by * cols + bx, e: blockGradientEnergy(blur, bx, by) });
    }
  }
  energy.sort((a, b) => a.e - b.e);
  const keep = Math.max(1, Math.floor(FLAT_SHARE * energy.length));
  return energy.slice(0, keep).map((b) => b.i);
}

/** Sum of squared central differences over block (bx, by), edge clamped. */
function blockGradientEnergy(img: FloatImage, bx: number, by: number): number {
  const { width: w, height: h, data: d } = img;
  let e = 0;
  for (let y = by * QUALITY_BLOCK; y < (by + 1) * QUALITY_BLOCK; y++) {
    const yu = Math.max(0, y - 1);
    const yd = Math.min(h - 1, y + 1);
    for (let x = bx * QUALITY_BLOCK; x < (bx + 1) * QUALITY_BLOCK; x++) {
      const gx =
        d[y * w + Math.min(w - 1, x + 1)]! - d[y * w + Math.max(0, x - 1)]!;
      const gy = d[yd * w + x]! - d[yu * w + x]!;
      e += gx * gx + gy * gy;
    }
  }
  return e;
}

/**
 * Noise standard deviation on the given blocks: per block the standard
 * deviation of the pixels about their least-squares plane (n - 3 degrees
 * of freedom), then the median over the blocks of the variance, square
 * rooted. The plane takes out shading; noise of every frequency counts,
 * so noise that a warp has low-passed reads at its true level (a
 * high-pass mask would read it far too low). NaN with no block.
 */
export function noiseSigmaInBlocks(
  luma: FloatImage,
  blocks: readonly number[]
): number {
  assertLuma(luma, 'noiseSigmaInBlocks');
  const w = luma.width;
  const cols = Math.floor(w / QUALITY_BLOCK);
  const count = cols * Math.floor(luma.height / QUALITY_BLOCK);
  for (const block of blocks) {
    if (!Number.isInteger(block) || block < 0 || block >= count)
      throw new RangeError(
        `noiseSigmaInBlocks: block ${block} is outside the image's ${count} blocks`
      );
  }
  const d = luma.data;
  const b = QUALITY_BLOCK;
  const half = (b - 1) / 2;
  // Sum of (x - mean)^2 over a block row: the same for x and y.
  let sxx = 0;
  for (let k = 0; k < b; k++) sxx += (k - half) ** 2;
  sxx *= b;
  const variances: number[] = [];
  for (const block of blocks) {
    const bx = (block % cols) * b;
    const by = Math.floor(block / cols) * b;
    let sum = 0;
    let sx = 0;
    let sy = 0;
    let sq = 0;
    for (let y = 0; y < b; y++) {
      for (let x = 0; x < b; x++) {
        const v = d[(by + y) * w + bx + x]!;
        sum += v;
        sx += (x - half) * v;
        sy += (y - half) * v;
        sq += v * v;
      }
    }
    const n = b * b;
    // Residual sum of squares about the plane: total minus what the mean and the two slopes explain.
    const rss = sq - (sum * sum) / n - (sx * sx) / sxx - (sy * sy) / sxx;
    variances.push(Math.max(0, rss) / (n - 3));
  }
  return variances.length > 0 ? Math.sqrt(interpolatingMedian(variances)) : NaN;
}

/** The noise of `luma` on its own flattest blocks, and those blocks. */
export function estimateNoiseSigma(luma: FloatImage): {
  sigma: number;
  blocks: number[];
} {
  const blocks = selectFlatBlocks(luma);
  return { sigma: noiseSigmaInBlocks(luma, blocks), blocks };
}

/**
 * One edge site per 16 x 16 block: the pixel of largest Sobel magnitude,
 * kept when that magnitude is at least 48 (about 6 grey levels per pixel);
 * the 256 strongest, strongest first.
 * Sites lie at least 11 px inside the image, so a profile and the
 * lanczos3 taps of its samples stay inside.
 */
export function findEdgeSites(luma: FloatImage): EdgeSite[] {
  assertLuma(luma, 'findEdgeSites');
  const sites: EdgeSite[] = [];
  for (let by = 0; by + QUALITY_BLOCK <= luma.height; by += QUALITY_BLOCK) {
    for (let bx = 0; bx + QUALITY_BLOCK <= luma.width; bx += QUALITY_BLOCK) {
      const site = strongestEdgeInBlock(luma, bx, by);
      if (site) sites.push(site);
    }
  }
  return sites.sort((a, b) => b.strength - a.strength).slice(0, MAX_SITES);
}

/** The pixel of largest Sobel magnitude in block (bx, by), at least `MIN_SOBEL`, at least 11 px inside the image. */
function strongestEdgeInBlock(
  luma: FloatImage,
  bx: number,
  by: number
): EdgeSite | null {
  const { width: w, height: h, data: d } = luma;
  // Profile reach along and across the edge, plus the lanczos3 taps.
  const margin = PROFILE_HALF + LINES_HALF + 3;
  let site: EdgeSite | null = null;
  let best = MIN_SOBEL;
  const yEnd = Math.min(h - margin, by + QUALITY_BLOCK);
  const xEnd = Math.min(w - margin, bx + QUALITY_BLOCK);
  for (let y = Math.max(margin, by); y < yEnd; y++) {
    for (let x = Math.max(margin, bx); x < xEnd; x++) {
      const i = y * w + x;
      const gx =
        d[i - w + 1]! +
        2 * d[i + 1]! +
        d[i + w + 1]! -
        d[i - w - 1]! -
        2 * d[i - 1]! -
        d[i + w - 1]!;
      const gy =
        d[i + w - 1]! +
        2 * d[i + w]! +
        d[i + w + 1]! -
        d[i - w - 1]! -
        2 * d[i - w]! -
        d[i - w + 1]!;
      const m = Math.hypot(gx, gy);
      if (m < best) continue;
      best = m;
      site = { x: x + 0.5, y: y + 0.5, nx: gx / m, ny: gy / m, strength: m };
    }
  }
  return site;
}

/** Error function (Abramowitz and Stegun 7.1.26, error under 1.5e-7). */
function erf(x: number): number {
  const a = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * a);
  const y =
    1 -
    ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) *
      t +
      0.254829592) *
      t *
      Math.exp(-a * a);
  return x < 0 ? -y : y;
}

/** 10-90 % width of an edge blurred by a Gaussian of unit sigma: 2 * 1.28155. */
const WIDTH_PER_SIGMA = 2.5631;

/**
 * Least-squares fit of `lo + (hi - lo) * Phi((t - c) / s)` to a profile
 * (damped Gauss-Newton, 4 parameters); null when it does not settle.
 */
function fitEdge(
  t: Float64Array,
  p: Float64Array,
  start: { lo: number; hi: number }
): { lo: number; hi: number; c: number; s: number } | null {
  // Parameters [lo, hi, c, s].
  let x: Float64Array = Float64Array.of(start.lo, start.hi, 0, 1);
  let lambda = 1e-3;
  let current = edgeCost(t, p, x);
  for (let it = 0; it < 30; it++) {
    const step = dampedEdgeStep(t, p, x, current, lambda);
    if (!step) break;
    const done = current - step.cost < 1e-9 * current;
    x = step.x;
    current = step.cost;
    lambda = Math.max(1e-7, step.lambda / 10);
    if (done) break;
  }
  const lo = x[0]!;
  const hi = x[1]!;
  const c = x[2]!;
  const s = x[3]!;
  return Number.isFinite(s) ? { lo, hi, c, s } : null;
}

/** The blurred-step model at t for parameters [lo, hi, c, s]. */
function edgeModel(x: Float64Array, t: number): number {
  return (
    x[0]! +
    (x[1]! - x[0]!) * 0.5 * (1 + erf((t - x[2]!) / (x[3]! * Math.SQRT2)))
  );
}

function edgeCost(t: Float64Array, p: Float64Array, x: Float64Array): number {
  let e = 0;
  for (let k = 0; k < t.length; k++) {
    const r = p[k]! - edgeModel(x, t[k]!);
    e += r * r;
  }
  return e;
}

/** Gauss-Newton normal equations `a` (4 x 4) and gradient `g` of the edge fit at `x`. */
function edgeNormalEquations(
  t: Float64Array,
  p: Float64Array,
  x: Float64Array
): { a: Float64Array; g: Float64Array } {
  const lo = x[0]!;
  const hi = x[1]!;
  const c = x[2]!;
  const s = x[3]!;
  const a = new Float64Array(16);
  const g = new Float64Array(4);
  for (let k = 0; k < t.length; k++) {
    const z = (t[k]! - c) / s;
    const phi = 0.5 * (1 + erf(z / Math.SQRT2));
    const pdf = Math.exp(-0.5 * z * z) / Math.sqrt(2 * Math.PI);
    const r = p[k]! - (lo + (hi - lo) * phi);
    const j = [
      1 - phi,
      phi,
      (-(hi - lo) * pdf) / s,
      (-(hi - lo) * pdf * z) / s,
    ];
    for (let u = 0; u < 4; u++) {
      g[u] = g[u]! + j[u]! * r;
      for (let v = 0; v < 4; v++) a[u * 4 + v] = a[u * 4 + v]! + j[u]! * j[v]!;
    }
  }
  return { a, g };
}

/**
 * One damped Gauss-Newton step from `x`: the damping is raised tenfold
 * until the cost falls (at most 8 tries); null when it never does.
 */
function dampedEdgeStep(
  t: Float64Array,
  p: Float64Array,
  x: Float64Array,
  current: number,
  lambda: number
): { x: Float64Array; cost: number; lambda: number } | null {
  const { a, g } = edgeNormalEquations(t, p, x);
  let damping = lambda;
  for (let tries = 0; tries < 8; tries++) {
    const m = Float64Array.from(a);
    for (let u = 0; u < 4; u++) m[u * 5] = m[u * 5]! * (1 + damping);
    const step = solve4(m, g);
    const next = step ? x.map((v, i) => v + step[i]!) : null;
    if (next && next[3]! > 0.05) {
      const cost = edgeCost(t, p, next);
      if (cost < current) return { x: next, cost, lambda: damping };
    }
    damping *= 10;
  }
  return null;
}

/** Gaussian elimination with partial pivoting on a 4 x 4 system; null when singular. */
function solve4(m: Float64Array, b: Float64Array): Float64Array | null {
  const a = Float64Array.from(m);
  const x = Float64Array.from(b);
  for (let col = 0; col < 4; col++) {
    if (!pivot(a, x, col)) return null;
    for (let r = col + 1; r < 4; r++) {
      const f = a[r * 4 + col]! / a[col * 4 + col]!;
      for (let k = col; k < 4; k++)
        a[r * 4 + k] = a[r * 4 + k]! - f * a[col * 4 + k]!;
      x[r] = x[r]! - f * x[col]!;
    }
  }
  for (let r = 3; r >= 0; r--) {
    let v = x[r]!;
    for (let k = r + 1; k < 4; k++) v -= a[r * 4 + k]! * x[k]!;
    x[r] = v / a[r * 4 + r]!;
  }
  return x;
}

/** Swap the row with the largest entry in `col` (from `col` down) into place; false when that entry is about 0. */
function pivot(a: Float64Array, x: Float64Array, col: number): boolean {
  let piv = col;
  for (let r = col + 1; r < 4; r++) {
    if (Math.abs(a[r * 4 + col]!) > Math.abs(a[piv * 4 + col]!)) piv = r;
  }
  if (!(Math.abs(a[piv * 4 + col]!) > 1e-12)) return false;
  if (piv === col) return true;
  for (let k = 0; k < 4; k++) {
    const tmp = a[col * 4 + k]!;
    a[col * 4 + k] = a[piv * 4 + k]!;
    a[piv * 4 + k] = tmp;
  }
  const tb = x[col]!;
  x[col] = x[piv]!;
  x[piv] = tb;
  return true;
}

/**
 * The 10-90 % rise width of the edge at `site`, px, or NaN. The profile
 * along the gradient (t from -6 to 6 in 0.25 px steps, lanczos3 samples;
 * bilinear would widen a 2.6 px edge by about 7 %) is averaged over five
 * parallel lines 1 px apart along the edge, then a blurred step
 * `lo + (hi - lo) * Phi((t - c) / s)` is fitted to it and the width is
 * 2.563 s. The fit, not the 10 % and 90 % crossings, gives the width:
 * the noise of a single frame cuts the crossings short (about 10 % narrow
 * at 4 grey levels of noise), which would make a clean merge look
 * blurred. NaN when the plateaus
 * (medians at |t| >= 4) differ by under 30 grey levels, the fit does not
 * settle, its centre lies more than 2 px off the site, or the width
 * exceeds 8 px.
 */
function edgeWidthAt(luma: FloatImage, site: EdgeSite): number {
  const n = Math.round((2 * PROFILE_HALF) / PROFILE_STEP) + 1;
  const t = new Float64Array(n);
  const p = new Float64Array(n);
  const low: number[] = [];
  const high: number[] = [];
  for (let k = 0; k < n; k++) {
    t[k] = -PROFILE_HALF + k * PROFILE_STEP;
    let v = 0;
    for (let l = -LINES_HALF; l <= LINES_HALF; l++) {
      v += sampleLanczos3(
        luma,
        site.x + t[k]! * site.nx - l * site.ny,
        site.y + t[k]! * site.ny + l * site.nx
      );
    }
    p[k] = v / (2 * LINES_HALF + 1);
    if (t[k]! <= -PLATEAU_FROM) low.push(p[k]!);
    if (t[k]! >= PLATEAU_FROM) high.push(p[k]!);
  }
  const lo = interpolatingMedian(low);
  const hi = interpolatingMedian(high);
  if (!(hi - lo >= MIN_CONTRAST)) return NaN;
  const fit = fitEdge(t, p, { lo, hi });
  if (!fit || !(Math.abs(fit.c) <= 2)) return NaN;
  const width = WIDTH_PER_SIGMA * fit.s;
  return width > 0 && width <= MAX_WIDTH ? width : NaN;
}

/**
 * Median 10-90 % widths of the same edge sites in two one-channel images
 * of one size, over the sites measured in both: a paired comparison, so
 * the change is not an artefact of measuring different edges. The sites
 * measured only in the first are counted as `lost`, so the edges the
 * pairing leaves out still show.
 */
export function measureEdgeWidths(
  first: FloatImage,
  second: FloatImage,
  sites: readonly EdgeSite[]
): EdgeWidths {
  assertLuma(first, 'measureEdgeWidths');
  assertLuma(second, 'measureEdgeWidths');
  assertSameSize(first, second, 'measureEdgeWidths');
  const a: number[] = [];
  const b: number[] = [];
  let lost = 0;
  for (const s of sites) {
    const wa = edgeWidthAt(first, s);
    if (!Number.isFinite(wa)) continue;
    const wb = edgeWidthAt(second, s);
    if (!Number.isFinite(wb)) {
      lost += 1;
      continue;
    }
    a.push(wa);
    b.push(wb);
  }
  if (a.length === 0) return { first: NaN, second: NaN, pairs: 0, lost };
  return {
    first: interpolatingMedian(a),
    second: interpolatingMedian(b),
    pairs: a.length,
    lost,
  };
}

/** A merge against the single frame: noise on the single frame's flat blocks, widths at its edge sites. */
export interface QualityComparison {
  /** Noise standard deviation, grey levels. */
  readonly noiseSingle: number;
  readonly noiseMerged: number;
  /** `noiseSingle / noiseMerged`: 2 means half the noise. */
  readonly noiseReduction: number;
  /** Median 10-90 % edge width, px. */
  readonly edgeWidthSingle: number;
  readonly edgeWidthMerged: number;
  /** `edgeWidthMerged / edgeWidthSingle - 1`: negative is sharper. */
  readonly edgeWidthChange: number;
  /** Edge sites measured in both. */
  readonly edgePairs: number;
  /** Edge sites measured in the single frame but not in the merge (a doubled or flattened edge). */
  readonly edgesLost: number;
}

/**
 * Compare a merge with the single frame, both one-channel luma of one
 * size. The blocks and sites are picked on the single frame; pass its
 * `estimateNoiseSigma` result and its `findEdgeSites` when they are
 * already known.
 */
export function compareQuality(
  single: FloatImage,
  merged: FloatImage,
  singleNoise: {
    sigma: number;
    blocks: readonly number[];
  } = estimateNoiseSigma(single),
  singleSites: readonly EdgeSite[] = findEdgeSites(single)
): QualityComparison {
  assertSameSize(single, merged, 'compareQuality');
  const noiseMerged = noiseSigmaInBlocks(merged, singleNoise.blocks);
  const widths = measureEdgeWidths(single, merged, singleSites);
  return {
    noiseSingle: singleNoise.sigma,
    noiseMerged,
    noiseReduction: singleNoise.sigma / noiseMerged,
    edgeWidthSingle: widths.first,
    edgeWidthMerged: widths.second,
    edgeWidthChange: widths.second / widths.first - 1,
    edgePairs: widths.pairs,
    edgesLost: widths.lost,
  };
}
