/**
 * EXPERIMENTAL burst photo merge: the robust 1x pipeline. Select the
 * sharpest frame as reference, skip the merge when its noise is below the
 * gate, register every kept frame by a homography (seeded by the poses,
 * gain and offset solved with it), measure the residual tile flow, warp
 * with lanczos3, merge by a trimmed mean, optionally sharpen when the
 * noise allows it, and report the noise reduction and the edge width
 * change. Pure and synchronous; the caller decides where it runs. The
 * drizzle pipeline (`burst-pipeline.ts`) stays for 2x super-resolution.
 *
 * Sidecar: `burst-robust-pipeline.ts.md`.
 */

import { sharpnessScore } from '../image-quality.js';
import {
  cropImage,
  DEFAULT_UNSHARP,
  luminance,
  unsharpMask,
  type FloatImage,
} from './burst-image.js';
import {
  homographyFromTransform,
  transformFromHomography,
  type Homography,
} from './burst-homography.js';
import { fitHomography } from './burst-homography-fit.js';
import {
  selectBurstFrames,
  type BurstFrame,
  type BurstRegistrationMode,
} from './burst-pipeline.js';
import {
  compareQuality,
  type EdgeSite,
  estimateNoiseSigma,
  findEdgeSites,
  measureEdgeWidths,
  noiseSigmaInBlocks,
  type QualityComparison,
} from './burst-quality.js';
import {
  mergeStack,
  type MergeRule,
  type StackSample,
} from './burst-stack-merge.js';
import {
  estimateTileFlow,
  prepareFlowReference,
  sampleFlow,
  type FlowField,
} from './burst-tile-flow.js';
import {
  IDENTITY_TRANSFORM,
  relativeTransform,
  type BurstTransform,
} from './burst-transform.js';
import { warpBand, type PointMap } from './burst-warp.js';

export interface RobustMergeOptions {
  /** Share of the burst kept, sharpest first, (0, 1] (default 1: the trimmed mean wants every frame). */
  readonly keepFraction?: number;
  /** Default `pose-seeded`; `pose-only` keeps the pose seed and skips the fit. */
  readonly registration?: BurstRegistrationMode;
  /** Merge rule (default `trimmed`). */
  readonly rule?: MergeRule;
  /** Share trimmed at each end, [0, 0.5) (default 0.25). */
  readonly trimFraction?: number;
  /** Measure and apply the residual tile flow (default true). */
  readonly tileFlow?: boolean;
  /** Tile edge of the flow, at least 16 (default 64). */
  readonly tileSize?: number;
  /** Unsharp-mask amount after the merge, 0 for none (default 0.5). */
  readonly sharpenAmount?: number;
  /** Unsharp-mask blur sigma, px (default 1). */
  readonly sharpenSigma?: number;
  /** Skip the merge when the reference's noise is below this, grey levels; 0 disables (default 0: phone frames read below 1 and still gain). */
  readonly noiseGate?: number;
  /** Clock in ms for the stage timings (default `performance.now`). */
  readonly now?: () => number;
}

interface RobustFrameInfo {
  readonly index: number;
  /** Reference pixel to frame pixel. */
  readonly refToFrame: Homography;
  /** The rigid read-back of `refToFrame`, frame to reference (for diagnostics). */
  readonly transform: BurstTransform;
  /** `none`: neither the image nor a pose placed it; the merge leaves it out. */
  readonly method: 'reference' | 'image' | 'seed' | 'none';
  /** Factor that brings the frame's brightness to the reference's (1 / fitted gain). */
  readonly gain: number;
  /** Fitted offset: the frame is about `reference / gain + offset`. */
  readonly offset: number;
  /** Tiles of the flow measured (not filled), or 0 without flow. */
  readonly flowTiles: number;
}

/** The honest report: what the merge did to noise and to edges, against the single frame. */
interface RobustQuality extends QualityComparison {
  /** `skipped`: the reference's noise was below the gate, the result is the reference. */
  readonly gate: 'merged' | 'skipped';
  /** Whether the unsharp mask was applied (only when the noise stayed at or below the single frame's). */
  readonly sharpened: boolean;
  /**
   * `edgeWidthChange` of the merge before the unsharp mask, from the same
   * candidate sites (equal to `edgeWidthChange` when the mask was not
   * applied): the mask narrows edges, which can hide a merge that blurred
   * them. NaN when no site pairs up.
   */
  readonly edgeWidthChangeUnsharpened: number;
  /**
   * The sites that change rests on. The mask moves edges across the width
   * and contrast limits, so this can differ from `edgePairs`.
   */
  readonly edgePairsUnsharpened: number;
}

export interface RobustMergeResult {
  readonly image: FloatImage;
  readonly reference: number;
  /** Kept frames, sharpest first. */
  readonly kept: readonly number[];
  /** Variance-of-Laplacian sharpness per input frame (selection only). */
  readonly sharpness: readonly number[];
  readonly frames: readonly RobustFrameInfo[];
  readonly quality: RobustQuality;
  readonly timingsMs: {
    readonly select: number;
    readonly gate: number;
    readonly register: number;
    readonly flow: number;
    readonly merge: number;
    readonly sharpen: number;
    readonly report: number;
    readonly total: number;
  };
}

/** Rows warped at once: bounds the warped stack to this many rows of every frame. */
const BAND_ROWS = 32;

function check(ok: boolean, message: string): void {
  if (!ok) throw new RangeError(`mergeBurstRobust: ${message}`);
}

/** Every option with its default filled in. */
type ResolvedOptions = Required<RobustMergeOptions>;

const or = <T>(value: T | undefined, fallback: T): T =>
  value === undefined ? fallback : value;

function resolveOptions(o: RobustMergeOptions): ResolvedOptions {
  return {
    keepFraction: or(o.keepFraction, 1),
    registration: or(o.registration, 'pose-seeded'),
    rule: or(o.rule, 'trimmed'),
    trimFraction: or(o.trimFraction, 0.25),
    tileFlow: or(o.tileFlow, true),
    tileSize: or(o.tileSize, 64),
    sharpenAmount: or(o.sharpenAmount, DEFAULT_UNSHARP.amount),
    sharpenSigma: or(o.sharpenSigma, DEFAULT_UNSHARP.sigma),
    noiseGate: or(o.noiseGate, 0),
    now: or(o.now, () => performance.now()),
  };
}

const finiteAtLeast = (v: number, min: number): boolean =>
  Number.isFinite(v) && v >= min;

function validate(frames: readonly BurstFrame[], o: ResolvedOptions): void {
  check(frames.length > 0, 'no frames');
  const first = frames[0]!.image;
  const sameShape = (img: FloatImage) =>
    img.width === first.width &&
    img.height === first.height &&
    img.channels === first.channels;
  check(
    frames.every((f) => sameShape(f.image)),
    'every frame must have one size and channel count'
  );
  const { keepFraction: keep, trimFraction: trim } = o;
  check(keep > 0 && keep <= 1, `keepFraction must be in (0, 1], got ${keep}`);
  check(
    trim >= 0 && trim < 0.5,
    `trimFraction must be in [0, 0.5), got ${trim}`
  );
  check(
    finiteAtLeast(o.tileSize, 16),
    `tileSize must be finite and at least 16, got ${o.tileSize}`
  );
  check(
    finiteAtLeast(o.sharpenAmount, 0),
    `sharpenAmount must be finite and not negative, got ${o.sharpenAmount}`
  );
  check(
    finiteAtLeast(o.sharpenSigma, 0) && o.sharpenSigma > 0,
    `sharpenSigma must be finite and positive, got ${o.sharpenSigma}`
  );
  check(
    finiteAtLeast(o.noiseGate, 0),
    `noiseGate must be finite and not negative, got ${o.noiseGate}`
  );
}

interface Placed {
  readonly info: RobustFrameInfo;
  /** Fitted gain and offset (frame = a * reference + b). */
  readonly a: number;
  readonly b: number;
  flow: FlowField | null;
}

function placement(
  index: number,
  method: RobustFrameInfo['method'],
  refToFrame: Homography,
  a: number,
  b: number,
  size: { readonly width: number; readonly height: number }
): Placed {
  const { width: w, height: h } = size;
  return {
    info: {
      index,
      refToFrame,
      transform:
        transformFromHomography(refToFrame, w, h) ?? IDENTITY_TRANSFORM,
      method,
      gain: 1 / a,
      offset: b,
      flowTiles: 0,
    },
    a,
    b,
    flow: null,
  };
}

/** The pose seed of `frame` relative to the reference's, as a homography; null without both poses. */
function seedHomography(
  refSeed: BurstTransform | undefined,
  seed: BurstTransform | undefined,
  size: FloatImage
): Homography | null {
  if (!seed || !refSeed) return null;
  return homographyFromTransform(
    relativeTransform(seed, refSeed),
    size.width,
    size.height
  );
}

function placeFrame(
  frames: readonly BurstFrame[],
  lumas: readonly FloatImage[],
  reference: number,
  index: number,
  mode: BurstRegistrationMode
): Placed {
  const refLuma = lumas[reference]!;
  const identity = homographyFromTransform(
    IDENTITY_TRANSFORM,
    refLuma.width,
    refLuma.height
  );
  if (index === reference) {
    return placement(index, 'reference', identity, 1, 0, refLuma);
  }
  const seedH = seedHomography(
    frames[reference]!.seed ?? undefined,
    frames[index]!.seed ?? undefined,
    refLuma
  );
  const fit =
    mode === 'pose-only' && seedH
      ? null
      : fitHomography(refLuma, lumas[index]!, {
          seed: mode === 'image-only' ? null : seedH,
        });
  if (fit?.method === 'image') {
    return placement(
      index,
      'image',
      fit.refToFrame,
      fit.gain,
      fit.offset,
      refLuma
    );
  }
  return seedH
    ? placement(index, 'seed', seedH, 1, 0, refLuma)
    : placement(index, 'none', identity, 1, 0, refLuma);
}

function pointMap(h: Homography, flow: FlowField | null): PointMap {
  const d = new Float64Array(2);
  return (x, y, out) => {
    let px = x;
    let py = y;
    if (flow) {
      sampleFlow(flow, x, y, d);
      px += d[0]!;
      py += d[1]!;
    }
    const q = h[6] * px + h[7] * py + h[8];
    out[0] = (h[0] * px + h[1] * py + h[2]) / q;
    out[1] = (h[3] * px + h[4] * py + h[5]) / q;
  };
}

/** Warp every placed frame band by band and merge each band. */
function mergePlaced(
  frames: readonly BurstFrame[],
  placed: readonly Placed[],
  reference: number,
  rule: MergeRule,
  trimFraction: number
): FloatImage {
  const ref = frames[reference]!.image;
  const out = {
    width: ref.width,
    height: ref.height,
    channels: ref.channels,
    data: new Float32Array(ref.data.length),
  };
  const used = placed.filter((p) => p.info.method !== 'none');
  const maps = used.map((p) => pointMap(p.info.refToFrame, p.flow));
  for (let y0 = 0; y0 < ref.height; y0 += BAND_ROWS) {
    const y1 = Math.min(ref.height, y0 + BAND_ROWS);
    const samples: StackSample[] = used.map((p, k) => {
      if (p.info.method === 'reference')
        return { image: cropImage(ref, 0, y0, ref.width, y1 - y0) };
      const band = warpBand(
        frames[p.info.index]!.image,
        maps[k]!,
        ref.width,
        y0,
        y1
      );
      return { image: band.image, valid: band.valid, gain: p.a, offset: p.b };
    });
    const merged = mergeStack(samples, { rule, trimFraction }).image;
    out.data.set(merged.data, y0 * ref.width * ref.channels);
  }
  return out;
}

/** The residual tile flow of every image-placed frame, against one prepared reference. */
function measureFlows(
  placed: readonly Placed[],
  lumas: readonly FloatImage[],
  refLuma: FloatImage,
  tileSize: number
): void {
  const flowRef = prepareFlowReference(refLuma);
  for (const p of placed) {
    if (p.info.method !== 'image') continue;
    p.flow = estimateTileFlow(
      flowRef,
      lumas[p.info.index]!,
      p.info.refToFrame,
      { gain: p.a, offset: p.b },
      { tileSize }
    );
  }
}

/** The unsharp-masked merge when its noise on the single frame's flat blocks stays at or below the single frame's. */
function sharpenIfQuiet(
  merged: FloatImage,
  noise: { sigma: number; blocks: readonly number[] },
  o: ResolvedOptions
): { image: FloatImage; sharpened: boolean } {
  if (!(o.sharpenAmount > 0)) return { image: merged, sharpened: false };
  const s = unsharpMask(merged, o.sharpenAmount, o.sharpenSigma);
  return noiseSigmaInBlocks(luminance(s), noise.blocks) <= noise.sigma
    ? { image: s, sharpened: true }
    : { image: merged, sharpened: false };
}

/** The edge width change of the merge before sharpening and its pairs, at the single frame's edge sites. */
function unsharpenedEdgeChange(
  refLuma: FloatImage,
  merged: FloatImage,
  sites: readonly EdgeSite[]
): { change: number; pairs: number } {
  const w = measureEdgeWidths(refLuma, luminance(merged), sites);
  return {
    change: w.pairs > 0 ? w.second / w.first - 1 : Number.NaN,
    pairs: w.pairs,
  };
}

const measuredTiles = (p: Placed): number =>
  p.flow ? p.flow.measured.reduce((s, m) => s + m, 0) : 0;

/**
 * Merge a burst at 1x with the reference frame's geometry. Throws
 * `RangeError` for an empty burst, frames of different size or channel
 * count, or an option out of range.
 */
export function mergeBurstRobust(
  frames: readonly BurstFrame[],
  options: RobustMergeOptions = {}
): RobustMergeResult {
  const o = resolveOptions(options);
  validate(frames, o);
  const now = o.now;
  const t0 = now();
  const lumas = frames.map((f) => luminance(f.image));
  const sharpness = lumas.map((l) => sharpnessScore(l.data, l.width, l.height));
  const { reference, kept } = selectBurstFrames(sharpness, o.keepFraction);
  const t1 = now();

  const refLuma = lumas[reference]!;
  const noise = estimateNoiseSigma(refLuma);
  // A noise that could not be measured (NaN) is below any gate but 0.
  const skip =
    (o.noiseGate > 0 && !(noise.sigma >= o.noiseGate)) || kept.length < 2;
  const used = skip ? [reference] : kept;
  const t2 = now();

  const placed = used.map((i) =>
    placeFrame(frames, lumas, reference, i, o.registration)
  );
  const t3 = now();

  if (o.tileFlow) measureFlows(placed, lumas, refLuma, o.tileSize);
  const t4 = now();

  const single = frames[reference]!.image;
  const merged = skip
    ? { ...single, data: Float32Array.from(single.data) }
    : mergePlaced(frames, placed, reference, o.rule, o.trimFraction);
  const t5 = now();

  const { image, sharpened } = skip
    ? { image: merged, sharpened: false }
    : sharpenIfQuiet(merged, noise, o);
  const t6 = now();

  const sites = findEdgeSites(refLuma);
  const report = compareQuality(refLuma, luminance(image), noise, sites);
  const unsharpened = sharpened
    ? unsharpenedEdgeChange(refLuma, merged, sites)
    : { change: report.edgeWidthChange, pairs: report.edgePairs };
  const t7 = now();

  return {
    image,
    reference,
    kept: used,
    sharpness,
    frames: placed.map((p) => ({ ...p.info, flowTiles: measuredTiles(p) })),
    quality: {
      gate: skip ? 'skipped' : 'merged',
      ...report,
      sharpened,
      edgeWidthChangeUnsharpened: unsharpened.change,
      edgePairsUnsharpened: unsharpened.pairs,
    },
    timingsMs: {
      select: t1 - t0,
      gate: t2 - t1,
      register: t3 - t2,
      flow: t4 - t3,
      merge: t5 - t4,
      sharpen: t6 - t5,
      report: t7 - t6,
      total: t7 - t0,
    },
  };
}
