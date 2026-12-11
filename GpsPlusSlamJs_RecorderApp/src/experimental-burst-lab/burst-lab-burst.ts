/**
 * EXPERIMENTAL burst photo lab: the pure part. Crops each camera grab to
 * its centre square, collects the burst (skipping duplicates and enforcing
 * frame spacing), runs one of the framework's experimental burst methods
 * (at 1x the robust merge with the pose seeds by default, or the
 * single-frame denoise then sharpen; at 2x always the drizzle merge), and
 * computes diagnostics (timing, frame difference, sub-pixel shift spread,
 * noise reduction, edge width change, time per stage).
 *
 * Sidecar: `burst-lab-burst.ts.md`.
 */

import {
  DEFAULT_UNSHARP,
  floatImageToRgba,
  luminance,
  resizeBicubic,
  rgbaToFloatImage,
  sampleBilinear,
  type FloatImage,
  type RgbaPixels,
} from 'gps-plus-slam-app-framework/ar/experimental-burst-photo/burst-image';
import { denoiseSharpenSingle } from 'gps-plus-slam-app-framework/ar/experimental-burst-photo/burst-denoise';
import {
  mergeBurst,
  type BurstFrame,
} from 'gps-plus-slam-app-framework/ar/experimental-burst-photo/burst-pipeline';
import {
  applyHomography,
  type Homography,
} from 'gps-plus-slam-app-framework/ar/experimental-burst-photo/burst-homography';
import { transformFromPoses } from 'gps-plus-slam-app-framework/ar/experimental-burst-photo/burst-pose-seed';
import {
  compareQuality,
  type QualityComparison,
} from 'gps-plus-slam-app-framework/ar/experimental-burst-photo/burst-quality';
import { mergeBurstRobust } from 'gps-plus-slam-app-framework/ar/experimental-burst-photo/burst-robust-pipeline';
import {
  applyTransform,
  IDENTITY_TRANSFORM,
  invertTransform,
  type BurstTransform,
} from 'gps-plus-slam-app-framework/ar/experimental-burst-photo/burst-transform';
import type {
  CameraIntrinsics,
  Pose,
} from 'gps-plus-slam-app-framework/ar/qr/qr-pose';

/** One camera image read back during the session, with its pose. */
export interface LabGrab {
  /** Top-left RGBA of the whole camera image. */
  readonly rgba: RgbaPixels;
  /** Camera pose (camera to the session's reference space). */
  readonly pose: Pose;
  /** Intrinsics of the whole camera image. */
  readonly intrinsics: CameraIntrinsics;
  /** XR frame time in ms (the animation-loop timestamp). */
  readonly timeMs: number;
  /** Time the readback took in ms. */
  readonly readbackMs: number;
}

/** One burst frame: the centre crop of a grab. */
export interface LabFrame {
  /** RGB, 0-255. */
  readonly image: FloatImage;
  readonly pose: Pose;
  /** Intrinsics of the crop (principal point moved with it). */
  readonly intrinsics: CameraIntrinsics;
  readonly timeMs: number;
  readonly readbackMs: number;
}

/**
 * The centre square of `size` (clamped to the shorter edge) as an RGB
 * float image, with the intrinsics moved to the crop.
 */
export function cropGrab(grab: LabGrab, size: number): LabFrame {
  const { width, height, data } = grab.rgba;
  const edge = Math.max(1, Math.min(Math.floor(size), width, height));
  const x0 = Math.floor((width - edge) / 2);
  const y0 = Math.floor((height - edge) / 2);
  const crop = new Uint8ClampedArray(edge * edge * 4);
  for (let y = 0; y < edge; y++) {
    const start = ((y0 + y) * width + x0) * 4;
    crop.set(data.subarray(start, start + edge * 4), y * edge * 4);
  }
  const { fx, fy, cx, cy } = grab.intrinsics;
  return {
    image: rgbaToFloatImage({ data: crop, width: edge, height: edge }, 'rgb'),
    pose: grab.pose,
    intrinsics: { fx, fy, cx: cx - x0, cy: cy - y0 },
    timeMs: grab.timeMs,
    readbackMs: grab.readbackMs,
  };
}

/**
 * Mean absolute luma difference (0-255) at or below which two consecutive
 * crops are treated as the same camera image. A repeated GPU readback of
 * the same texture differs by 0 (or tiny rounding); a new camera frame is
 * expected to differ by sensor noise of about 1 luma level or more.
 * Provisional: not measured on a phone (see the sidecar for the
 * measurement that settles it).
 */
const DUPLICATE_LUMA_MAD = 0.5;

/** Mean absolute Rec. 601 luma difference between two same-size crops without temporary buffers. */
function cropLumaMad(a: FloatImage, b: FloatImage): number {
  const n = a.width * a.height;
  if (n === 0) return 0;
  const ad = a.data;
  const bd = b.data;
  let sum = 0;
  if (a.channels < 3) {
    // Like `luminance`: below three channels the luma is channel 0.
    const c1 = a.channels;
    for (let p = 0; p < n; p++) {
      sum += Math.abs(ad[p * c1]! - bd[p * c1]!);
    }
    return sum / n;
  }
  const c = a.channels;
  for (let p = 0; p < n; p++) {
    const o = p * c;
    const la = 0.299 * ad[o]! + 0.587 * ad[o + 1]! + 0.114 * ad[o + 2]!;
    const lb = 0.299 * bd[o]! + 0.587 * bd[o + 1]! + 0.114 * bd[o + 2]!;
    sum += Math.abs(la - lb);
  }
  return sum / n;
}

/**
 * Whether `next` repeats `prev`'s camera image: a near-exact luma match
 * of the crop (`MAD <= 0.5` on the 0-255 scale). WebXR exposes no camera
 * image timestamp, so the pixels are the only evidence.
 */
export function isDuplicateFrame(prev: LabFrame, next: LabFrame): boolean {
  if (
    prev.image.width !== next.image.width ||
    prev.image.height !== next.image.height ||
    prev.image.channels !== next.image.channels
  ) {
    return false;
  }
  return cropLumaMad(prev.image, next.image) <= DUPLICATE_LUMA_MAD;
}

export interface BurstCollectorOptions {
  /** Minimum ms between kept frames (default 0: every new camera image). */
  readonly spacingMs?: number;
}

export interface BurstCollector {
  /** Whether `timeMs` satisfies the spacing requirement for the next frame. */
  readyFor(timeMs: number): boolean;
  /** Add a frame; true exactly when this frame fills the burst. */
  add(frame: LabFrame): boolean;
  readonly frames: readonly LabFrame[];
  /** Number of duplicate camera frames skipped so far. */
  readonly skippedDuplicates: number;
}

/**
 * Collects `count` distinct frames (at least two), enforcing `spacingMs`
 * between kept frames and skipping duplicate camera images.
 */
export function createBurstCollector(
  count: number,
  options: BurstCollectorOptions = {}
): BurstCollector {
  if (!Number.isInteger(count) || count < 2) {
    throw new RangeError(
      `createBurstCollector: count must be an integer of 2 or more, got ${count}`
    );
  }
  const spacingMs = options.spacingMs ?? 0;
  if (!Number.isFinite(spacingMs) || spacingMs < 0) {
    throw new RangeError(
      `createBurstCollector: spacingMs must be finite and >= 0, got ${spacingMs}`
    );
  }
  const frames: LabFrame[] = [];
  let skippedDuplicates = 0;

  const readyFor = (timeMs: number): boolean => {
    if (frames.length >= count) return false;
    if (frames.length === 0 || spacingMs === 0) return true;
    return timeMs - frames[frames.length - 1]!.timeMs >= spacingMs;
  };

  return {
    readyFor,
    add(frame) {
      if (frames.length >= count) return false;
      if (!readyFor(frame.timeMs)) return false;
      const last = frames[frames.length - 1];
      if (last && isDuplicateFrame(last, frame)) {
        skippedDuplicates += 1;
        return false;
      }
      frames.push(frame);
      return frames.length === count;
    },
    frames,
    get skippedDuplicates() {
      return skippedDuplicates;
    },
  };
}

/** The three lab settings the memory budget depends on. */
export interface LabBudgetSettings {
  readonly frames: number;
  readonly cropSize: number;
  /** Output pixels per input pixel. */
  readonly scale: number;
}

/**
 * Buffer bytes a drizzle merge holds at its peak, the end of the drizzle: per
 * burst pixel the float RGB frame and its luma (16 bytes), per output
 * pixel the drizzle's float64 sums, its weights, the bicubic fill and the
 * output (52 bytes). Measured in Node over the settings grid, the peak
 * resident memory grows by this plus 20 to 50 MB. The robust 1x merge
 * holds the same 16 bytes per burst pixel and no float64 sums; its peak is
 * not measured, and the cap counts it with this model.
 */
export function labMergeBytes(settings: LabBudgetSettings): number {
  const { frames, cropSize, scale } = settings;
  const out = scale * cropSize;
  return frames * cropSize * cropSize * 16 + out * out * 52;
}

/**
 * The merge's buffer budget: 160 MB, about half of the 300 MB the largest
 * setting reached, which risks the tab on a phone, leaving room for
 * WebGL, three.js and the readback. Not measured on a phone, so the
 * number is provisional. It caps 8 frames at 768 px and 2x, and 16 frames
 * at 768 px at either scale; any budget from 122 to 181 MB caps the same.
 */
export const LAB_MERGE_BUDGET_BYTES = 160e6;

export const withinLabBudget = (settings: LabBudgetSettings): boolean =>
  labMergeBytes(settings) <= LAB_MERGE_BUDGET_BYTES;

export interface BurstTimingStats {
  readonly spanMs: number;
  readonly meanGapMs: number;
  readonly maxGapMs: number;
  readonly skippedDuplicates: number;
}

/** Time span, mean/max inter-frame gaps and skipped duplicate count. */
export function burstTimingStats(
  frames: readonly LabFrame[],
  skippedDuplicates = 0
): BurstTimingStats {
  if (frames.length < 2) {
    return { spanMs: 0, meanGapMs: 0, maxGapMs: 0, skippedDuplicates };
  }
  const spanMs = frames[frames.length - 1]!.timeMs - frames[0]!.timeMs;
  let sumGap = 0;
  let maxGapMs = -Infinity;
  const gapCount = frames.length - 1;
  for (let i = 0; i < gapCount; i++) {
    const gap = frames[i + 1]!.timeMs - frames[i]!.timeMs;
    sumGap += gap;
    if (gap > maxGapMs) maxGapMs = gap;
  }
  return {
    spanMs,
    meanGapMs: sumGap / gapCount,
    maxGapMs,
    skippedDuplicates,
  };
}

export type PlacementMethod = 'reference' | 'image' | 'seed' | 'none';

export interface PlacedFrameInfo {
  readonly index: number;
  readonly transform: BurstTransform;
  readonly method: PlacementMethod;
  /** Factor that brings the frame's brightness to the reference's. */
  readonly gain: number;
  /** Fitted brightness offset of the frame (robust merge; default 0): reference = gain * (frame - offset). */
  readonly offset?: number;
  /** Reference pixel to frame pixel (robust merge): when present the difference is measured through it, not through `transform`. */
  readonly refToFrame?: Homography;
}

export interface FrameDifferenceStats {
  /** Mean absolute luma difference per placed non-reference frame. */
  readonly perFrame: readonly number[];
  readonly min: number;
  readonly max: number;
}

/** Reference pixel to frame pixel for a placement: its homography when it has one, else the inverse of its rigid transform. */
function refToFramePoint(
  info: PlacedFrameInfo,
  w: number,
  h: number
): (x: number, y: number) => [number, number] {
  const hom = info.refToFrame;
  if (hom) return (x, y) => applyHomography(hom, x, y);
  const inv = invertTransform(info.transform);
  return (x, y) => applyTransform(inv, x, y, w / 2, h / 2);
}

/** Mean absolute luma difference of one warped, exposure-matched frame against `refLuma` on in-bounds pixels. */
function warpedLumaMad(
  refLuma: FloatImage,
  frameLuma: FloatImage,
  info: PlacedFrameInfo
): number | null {
  const { width: w, height: h } = refLuma;
  const toFrame = refToFramePoint(info, w, h);
  const gain = info.gain;
  const offset = info.offset ?? 0;
  let sum = 0;
  let count = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [fx, fy] = toFrame(x + 0.5, y + 0.5);
      if (!(fx >= 0.5 && fx <= w - 0.5 && fy >= 0.5 && fy <= h - 0.5)) continue;
      sum += Math.abs(
        gain * (sampleBilinear(frameLuma, fx, fy) - offset) -
          refLuma.data[y * w + x]!
      );
      count += 1;
    }
  }
  return count > 0 ? sum / count : null;
}

/**
 * Mean absolute luma difference of each placed non-reference frame against
 * the reference after applying its placement (the homography when it has
 * one, else the rigid transform), exposure gain and brightness offset,
 * over pixels that fall inside the frame. Near zero means the burst holds
 * copies.
 */
export function frameDifferenceStats(
  frames: readonly LabFrame[],
  reference: number,
  placed: readonly PlacedFrameInfo[]
): FrameDifferenceStats {
  const refFrame = frames[reference];
  if (!refFrame) return { perFrame: [], min: 0, max: 0 };
  const refLuma = luminance(refFrame.image);
  const perFrame: number[] = [];

  for (const info of placed) {
    if (info.method === 'reference' || info.method === 'none') continue;
    const frame = frames[info.index];
    if (!frame) continue;
    const mad = warpedLumaMad(refLuma, luminance(frame.image), info);
    if (mad !== null) perFrame.push(mad);
  }

  if (perFrame.length === 0) return { perFrame, min: 0, max: 0 };
  return {
    perFrame,
    min: Math.min(...perFrame),
    max: Math.max(...perFrame),
  };
}

/**
 * Smallest covering arc of fractional parts on the unit circle `[0, 1)`:
 * 0 when all shifts share one phase, near 1 when uniformly spread. Avoids
 * treating `-0.01` and `+0.01` (0.99 and 0.01) as a 0.98 px spread.
 */
function circularFracSpread(values: readonly number[]): number {
  if (values.length < 2) return 0;
  const fracs = values
    .map((v) => {
      const f = ((v % 1) + 1) % 1;
      return f === 1 ? 0 : f;
    })
    .sort((a, b) => a - b);
  let maxGap = 1 - fracs[fracs.length - 1]! + fracs[0]!;
  for (let i = 0; i < fracs.length - 1; i++) {
    const gap = fracs[i + 1]! - fracs[i]!;
    if (gap > maxGap) maxGap = gap;
  }
  return Math.max(0, 1 - maxGap);
}

export interface SubpixelShiftSpread {
  readonly spreadX: number;
  readonly spreadY: number;
}

/**
 * Spread of the fractional parts of the registered shifts in x and y,
 * measured as the covering arc on `[0, 1)`. Near zero means a 2x merge
 * has no sub-pixel diversity to recover detail from.
 */
export function subpixelShiftSpread(
  transforms: readonly BurstTransform[]
): SubpixelShiftSpread {
  return {
    spreadX: circularFracSpread(transforms.map((t) => t.dx)),
    spreadY: circularFracSpread(transforms.map((t) => t.dy)),
  };
}

/** The frame-difference line; "no placed frame" keeps that case apart from zero-difference copies. */
export function formatFrameDiffLine(diff: FrameDifferenceStats): string {
  return diff.perFrame.length === 0
    ? 'frame diff to ref (luma MAD): no placed frame'
    : `frame diff to ref (luma MAD): min ${diff.min.toFixed(2)}, max ${diff.max.toFixed(2)}`;
}

/** The sub-pixel shift spread line; "n/a" below two placed frames keeps that case apart from zero spread. */
export function formatShiftSpreadLine(
  spread: SubpixelShiftSpread,
  placedCount: number
): string {
  return placedCount < 2
    ? 'sub-pixel shift spread: n/a (fewer than 2 placed frames)'
    : `sub-pixel shift spread: x ${spread.spreadX.toFixed(2)} px, y ${spread.spreadY.toFixed(2)} px`;
}

/**
 * Format the placement summary line. Counts only placed frames (weight > 0)
 * as merged, while also stating how many were selected.
 */
export function formatPlacementLine(
  methods: readonly PlacementMethod[],
  scale: number,
  reference: number
): string {
  const count = (m: PlacementMethod) => methods.filter((x) => x === m).length;
  const placed = methods.length - count('none');
  return (
    `${placed} merged (${methods.length} selected) at ${scale}x, ` +
    `reference frame ${reference + 1}; ` +
    `placed by image ${count('image')}, by pose ${count('seed')}, unplaced ${count('none')}`
  );
}

/** The method picked for 1x: the robust merge, or the sharpest single frame denoised then sharpened. */
export type LabOneXMethod = 'robust' | 'denoise';

/** The method that ran: the 1x choice, or the drizzle merge at 2x. */
export type LabMergeMethod = LabOneXMethod | 'drizzle';

export interface LabMergeOptions {
  /** Output pixels per input pixel, 1 or 2. */
  readonly scale: number;
  /** The method at 1x (default `robust`); 2x always runs the drizzle merge, the only one that adds pixels. */
  readonly merge?: LabOneXMethod;
  /** Depth the pose seed assumes for the scene, metres (default 2). */
  readonly sceneDepthM?: number;
  /** Number of duplicate camera frames skipped while capturing (default 0). */
  readonly skippedDuplicates?: number;
  /** Clock in ms (default `performance.now`). */
  readonly now?: () => number;
}

interface LabMergedFrameRecord {
  readonly index: number;
  readonly method: PlacementMethod | 'unselected';
  readonly transform: BurstTransform | null;
  /** Drizzle registration peak; `null` for the robust merge and unselected frames. */
  readonly peak: number | null;
  readonly gain: number | null;
  /** Robust fitted brightness offset; `null` for the drizzle merge and unselected frames. */
  readonly offset: number | null;
}

/** Noise and edge width of the merge against the single frame, on luma. */
type LabQuality = QualityComparison & {
  /** The edge width change before the unsharp mask (equal to `edgeWidthChange` when none was applied). */
  readonly edgeWidthChangeUnsharpened: number;
  /** The edges that change rests on (the mask can move edges across the width and contrast limits). */
  readonly edgePairsUnsharpened: number;
};

interface LabMergeDiagnostics {
  readonly timing: BurstTimingStats;
  readonly frameDiff: FrameDifferenceStats;
  readonly shiftSpread: SubpixelShiftSpread;
  /** Noise and 10-90 % edge width of the merge against the single frame, on luma. */
  readonly quality: LabQuality;
  /** `skipped`: the robust merge's noise gate kept the single frame (always `merged` for drizzle and denoise). */
  readonly gate: 'merged' | 'skipped';
  /** Whether an unsharp mask was applied (robust when the noise allows it, always for denoise, never for drizzle). */
  readonly sharpened: boolean;
  /** Time per stage in ms, in run order, ending with `total`. */
  readonly stagesMs: Readonly<Record<string, number>>;
}

export interface LabMergeResult {
  /** The reference (sharpest) frame, bicubic-upscaled to the merge's size. */
  readonly single: RgbaPixels;
  readonly merged: RgbaPixels;
  /** Index of the reference (sharpest) frame in the burst. */
  readonly reference: number;
  /** The merge that ran. */
  readonly method: LabMergeMethod;
  /** Placement outcome per input frame (in capture order). */
  readonly frames: readonly LabMergedFrameRecord[];
  /** Diagnostic numbers behind the summary lines. */
  readonly diagnostics: LabMergeDiagnostics;
  /** What happened, one line each, for the page. */
  readonly lines: readonly string[];
}

/**
 * Noise (grey levels) below which the robust merge keeps the single
 * frame: 0, off. Phone frames come out of the image processor already
 * denoised and read about 0.8 to 0.9 grey levels on daylight bursts, and
 * there the merge still halved the noise and narrowed the edges, so a
 * gate at 1 grey level kept the single frame on every burst.
 */
const LAB_NOISE_GATE = 0;

/** The single-frame filter that ran, for the summary line. */
interface DenoiseRun {
  readonly noiseSigma: number;
  readonly rangeSigma: number;
  readonly spatialSigma: number;
}

/** What either merge hands to the shared diagnostics. */
interface MergeRun {
  readonly image: FloatImage;
  readonly reference: number;
  readonly placed: readonly PlacedFrameInfo[];
  readonly records: readonly LabMergedFrameRecord[];
  readonly quality: LabQuality;
  readonly gate: 'merged' | 'skipped';
  readonly sharpened: boolean;
  readonly stagesMs: Readonly<Record<string, number>>;
  /** Set for the single-frame denoise only. */
  readonly denoise?: DenoiseRun;
}

function runRobust(
  burst: readonly BurstFrame[],
  now: (() => number) | undefined
): MergeRun {
  const r = mergeBurstRobust(burst, {
    noiseGate: LAB_NOISE_GATE,
    ...(now ? { now } : {}),
  });
  const t = r.timingsMs;
  const { gate, sharpened, ...quality } = r.quality;
  return {
    image: r.image,
    reference: r.reference,
    placed: r.frames,
    records: r.frames.map((f) => ({
      index: f.index,
      method: f.method,
      transform: f.transform,
      peak: null,
      gain: f.gain,
      offset: f.offset,
    })),
    quality,
    gate,
    sharpened,
    stagesMs: {
      select: t.select,
      gate: t.gate,
      register: t.register,
      flow: t.flow,
      merge: t.merge,
      sharpen: t.sharpen,
      report: t.report,
      total: t.total,
    },
  };
}

function runDenoise(
  frames: readonly LabFrame[],
  now: (() => number) | undefined
): MergeRun {
  const r = denoiseSharpenSingle(
    frames.map((f) => f.image),
    now ? { now } : {}
  );
  const t = r.timingsMs;
  return {
    image: r.image,
    reference: r.reference,
    placed: [
      {
        index: r.reference,
        method: 'reference',
        transform: IDENTITY_TRANSFORM,
        gain: 1,
      },
    ],
    records: [
      {
        index: r.reference,
        method: 'reference',
        transform: IDENTITY_TRANSFORM,
        peak: null,
        gain: 1,
        offset: null,
      },
    ],
    quality: r.quality,
    gate: 'merged',
    sharpened: true,
    stagesMs: {
      select: t.select,
      denoise: t.denoise,
      sharpen: t.sharpen,
      report: t.report,
      total: t.total,
    },
    denoise: {
      noiseSigma: r.noiseSigma,
      rangeSigma: r.rangeSigma,
      spatialSigma: r.spatialSigma,
    },
  };
}

/** The drizzle merge of every frame (the synthetic sweep shows 2x needs them all). */
function runDrizzle(
  burst: readonly BurstFrame[],
  scale: number,
  single: (reference: number) => FloatImage,
  now: () => number
): MergeRun {
  const r = mergeBurst(burst, { scale, keepFraction: 1, now });
  const t0 = now();
  const compared = compareQuality(
    luminance(single(r.reference)),
    luminance(r.image)
  );
  const quality = {
    ...compared,
    edgeWidthChangeUnsharpened: compared.edgeWidthChange,
    edgePairsUnsharpened: compared.edgePairs,
  };
  const report = now() - t0;
  const t = r.timingsMs;
  return {
    image: r.image,
    reference: r.reference,
    placed: r.frames,
    records: r.frames.map((f) => ({
      index: f.index,
      method: f.method,
      transform: f.transform,
      peak: f.peak,
      gain: f.gain,
      offset: null,
    })),
    quality,
    gate: 'merged',
    sharpened: false,
    stagesMs: {
      select: t.select,
      register: t.register,
      drizzle: t.merge,
      report,
      total: t.total + report,
    },
  };
}

const ms = (v: number) => `${Math.round(v)} ms`;

/** A number with `digits` decimals, or "n/a" when there is none (no flat block, no edge). */
const num = (v: number, digits = 2) =>
  Number.isFinite(v) ? v.toFixed(digits) : 'n/a';

/** The noise line: the single frame's noise, the merge's on the same flat blocks, and their ratio. */
function formatNoiseLine(q: QualityComparison): string {
  return (
    `noise: single ${num(q.noiseSingle)} grey levels, merge ${num(q.noiseMerged)} ` +
    `(reduction ${num(q.noiseReduction)}x)`
  );
}

/** A change as a signed percentage with one decimal, or `n/a` when not measured. */
const signedPct = (change: number) => {
  if (!Number.isFinite(change)) return 'n/a';
  const pct = change * 100;
  return `${pct >= 0 ? '+' : ''}${pct.toFixed(1)} %`;
};

const edges = (n: number) => `${n} edge${n === 1 ? '' : 's'}`;

/**
 * The edge line: median 10-90 % width on the single frame and the merge,
 * the change, the edges measured and those lost in the merge, and after
 * an unsharp mask the change the merge made before it.
 */
export function formatEdgeLine(q: LabQuality, sharpened: boolean): string {
  if (q.edgePairs === 0 || !Number.isFinite(q.edgeWidthChange)) {
    const lost = q.edgesLost > 0 ? `, ${q.edgesLost} lost in the merge` : '';
    return `10-90 % edge width: n/a (no edge measured in both images${lost})`;
  }
  const before = sharpened
    ? `; before the unsharp mask ${signedPct(q.edgeWidthChangeUnsharpened)} ` +
      `(${edges(q.edgePairsUnsharpened)})`
    : '';
  return (
    `10-90 % edge width: single ${num(q.edgeWidthSingle)} px, merge ${num(q.edgeWidthMerged)} px ` +
    `(${signedPct(q.edgeWidthChange)}, ${edges(q.edgePairs)}, ` +
    `${q.edgesLost} lost in the merge)${before}`
  );
}

/** The robust merge's last step: whether the unsharp mask ran. */
function formatSharpenLine(run: MergeRun): string {
  if (run.gate === 'skipped') {
    return 'noise gate: merge skipped, the single frame is the result';
  }
  return run.sharpened
    ? 'unsharp mask applied'
    : 'unsharp mask not applied (it would have left more noise than the single frame)';
}

/** What the single-frame method did, in place of the burst placement lines. */
function formatDenoiseLine(reference: number, d: DenoiseRun): string {
  return (
    `single frame ${reference + 1} denoised: bilateral, range sigma ${num(d.rangeSigma, 1)} grey levels ` +
    `(from its noise ${num(d.noiseSigma)}), spatial sigma ${d.spatialSigma} px; ` +
    `then unsharp mask ${DEFAULT_UNSHARP.amount}, sigma ${DEFAULT_UNSHARP.sigma} px`
  );
}

function formatStagesLine(
  method: LabMergeMethod,
  stagesMs: Readonly<Record<string, number>>
): string {
  const stages = Object.entries(stagesMs)
    .filter(([name]) => name !== 'total')
    .map(([name, v]) => `${name} ${ms(v)}`)
    .join(', ');
  return `merge ${ms(stagesMs['total'] ?? 0)} on this device (${method}: ${stages})`;
}

function frameRecords(
  count: number,
  records: readonly LabMergedFrameRecord[]
): LabMergedFrameRecord[] {
  const byIndex = new Map(records.map((r) => [r.index, r]));
  return Array.from(
    { length: count },
    (_, index) =>
      byIndex.get(index) ?? {
        index,
        method: 'unselected',
        transform: null,
        peak: null,
        gain: null,
        offset: null,
      }
  );
}

/**
 * Merge the burst. Every frame is seeded from its pose relative to the
 * first. At 1x the robust merge runs by default (every frame, trimmed
 * mean), or on request the sharpest single frame is denoised and
 * sharpened; at 2x the drizzle merge runs on every frame. Throws
 * `RangeError` for fewer than two frames (the framework's own errors pass
 * through).
 */
export function runLabMerge(
  frames: readonly LabFrame[],
  options: LabMergeOptions
): LabMergeResult {
  if (frames.length < 2) {
    throw new RangeError('runLabMerge: needs at least two frames');
  }
  const depth = options.sceneDepthM ?? 2;
  const first = frames[0]!;
  const burst = frames.map((f) => ({
    image: f.image,
    seed: transformFromPoses(
      first.pose,
      f.pose,
      f.intrinsics,
      f.image.width,
      f.image.height,
      depth
    ),
  }));
  const method: LabMergeMethod =
    options.scale === 1 ? (options.merge ?? 'robust') : 'drizzle';
  const singleOf = (reference: number) =>
    resizeBicubic(frames[reference]!.image, options.scale);
  const run = dispatchMerge(method, frames, burst, options, singleOf);
  const singleFloat = singleOf(run.reference);
  const readback = frames.reduce((s, f) => s + f.readbackMs, 0) / frames.length;
  const timing = burstTimingStats(frames, options.skippedDuplicates ?? 0);
  const frameDiff = frameDifferenceStats(frames, run.reference, run.placed);
  const placedTransforms = run.placed
    .filter((f) => f.method !== 'none')
    .map((f) => f.transform);
  const shiftSpread = subpixelShiftSpread(placedTransforms);

  const skipped = timing.skippedDuplicates;
  const methodLines = run.denoise
    ? [formatDenoiseLine(run.reference, run.denoise)]
    : [
        formatPlacementLine(
          run.placed.map((f) => f.method),
          options.scale,
          run.reference
        ),
        formatFrameDiffLine(frameDiff),
        formatShiftSpreadLine(shiftSpread, placedTransforms.length),
      ];
  const lines = [
    `${frames.length} frames over ${ms(timing.spanMs)} ` +
      `(gaps: mean ${ms(timing.meanGapMs)}, max ${ms(timing.maxGapMs)}; ` +
      `${skipped} duplicate${skipped === 1 ? '' : 's'} skipped), ` +
      `${first.image.width} px crop, readback ${readback.toFixed(1)} ms per frame`,
    ...methodLines,
    formatNoiseLine(run.quality),
    formatEdgeLine(run.quality, run.sharpened),
    ...(method === 'robust' ? [formatSharpenLine(run)] : []),
    formatStagesLine(method, run.stagesMs),
  ];
  return {
    single: floatImageToRgba(singleFloat),
    merged: floatImageToRgba(run.image),
    reference: run.reference,
    method,
    frames: frameRecords(frames.length, run.records),
    diagnostics: {
      timing,
      frameDiff,
      shiftSpread,
      quality: run.quality,
      gate: run.gate,
      sharpened: run.sharpened,
      stagesMs: run.stagesMs,
    },
    lines,
  };
}

/** Runs the merge the lab picked: robust or denoise at 1x, drizzle at 2x. */
function dispatchMerge(
  method: LabMergeMethod,
  frames: readonly LabFrame[],
  burst: readonly BurstFrame[],
  options: LabMergeOptions,
  singleOf: (reference: number) => FloatImage
): MergeRun {
  if (method === 'robust') return runRobust(burst, options.now);
  if (method === 'denoise') return runDenoise(frames, options.now);
  return runDrizzle(
    burst,
    options.scale,
    singleOf,
    options.now ?? (() => performance.now())
  );
}
