/**
 * Test-only (EXPERIMENTAL burst photo merge): a synthetic burst with a
 * known ground truth. A scene of disks and thin bars with detail above the
 * frame's Nyquist limit, rendered like a small camera would: optical blur,
 * pixel-area integration, motion blur along a line, Gaussian noise and
 * 8-bit quantisation, under a known transform per frame. The truth is the
 * same camera without motion blur or noise, at 1x and 2x resolution.
 *
 * Sidecar: `burst-synthetic.ts.md`.
 */

import {
  createFloatImage,
  gaussianBlur,
  resizeBicubic,
  sampleBilinear,
  type FloatImage,
} from './burst-image.js';
import { psnr, ssim } from './burst-metrics.js';
import {
  mergeBurst,
  type BurstFrame,
  type BurstRegistrationMode,
  type MergeBurstResult,
} from './burst-pipeline.js';
import { mulberry32 } from '../../utils/mulberry32.js';
import {
  applyTransform,
  relativeTransform,
  type BurstTransform,
} from './burst-transform.js';

export interface SyntheticScene {
  /** Frame size in pixels at 1x. */
  readonly width: number;
  readonly height: number;
  /** Raster pixels per frame pixel. */
  readonly oversample: number;
  /** Frame pixels of scene beyond each frame edge. */
  readonly margin: number;
  readonly raster: FloatImage;
}

export interface SceneOptions {
  readonly width: number;
  readonly height: number;
  /** Lens blur, Gaussian sigma in frame pixels (default 0.5). */
  readonly opticalSigma?: number;
  readonly oversample?: number;
  readonly margin?: number;
  readonly seed?: number;
}

function gauss(rng: () => number): number {
  const u1 = Math.max(rng(), 1e-12);
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * rng());
}

/** Paint `value` where `inside(x, y)` holds (frame coordinates) over a frame-coordinate box. */
function paint(
  raster: FloatImage,
  o: number,
  margin: number,
  box: readonly [number, number, number, number],
  value: number,
  inside: (x: number, y: number) => boolean
): void {
  const a0 = Math.max(0, Math.floor((box[0] + margin) * o));
  const a1 = Math.min(raster.width - 1, Math.ceil((box[2] + margin) * o));
  const b0 = Math.max(0, Math.floor((box[1] + margin) * o));
  const b1 = Math.min(raster.height - 1, Math.ceil((box[3] + margin) * o));
  for (let b = b0; b <= b1; b++) {
    const y = (b + 0.5) / o - margin;
    for (let a = a0; a <= a1; a++) {
      if (inside((a + 0.5) / o - margin, y))
        raster.data[b * raster.width + a] = value;
    }
  }
}

/** A deterministic scene of disks and thin bars over a smooth background. */
export function makeScene(options: SceneOptions): SyntheticScene {
  const { width, height } = options;
  const o = options.oversample ?? 8;
  const margin = options.margin ?? 16;
  const rng = mulberry32(options.seed ?? 1);
  const raster = createFloatImage(
    (width + 2 * margin) * o,
    (height + 2 * margin) * o,
    1
  );
  for (let b = 0; b < raster.height; b++) {
    const y = (b + 0.5) / o - margin;
    for (let a = 0; a < raster.width; a++) {
      const x = (a + 0.5) / o - margin;
      raster.data[b * raster.width + a] =
        120 + 35 * Math.sin(x * 0.07 + 1) * Math.cos(y * 0.05);
    }
  }
  const w = width + 2 * margin;
  const h = height + 2 * margin;
  const disks = Math.round((w * h) / 90);
  for (let k = 0; k < disks; k++) {
    const cx = rng() * w - margin;
    const cy = rng() * h - margin;
    const r = 0.6 + rng() * 4.4;
    paint(
      raster,
      o,
      margin,
      [cx - r, cy - r, cx + r, cy + r],
      20 + rng() * 215,
      (x, y) => (x - cx) ** 2 + (y - cy) ** 2 <= r * r
    );
  }
  const bars = Math.round((w * h) / 110);
  for (let k = 0; k < bars; k++) {
    const cx = rng() * w - margin;
    const cy = rng() * h - margin;
    const len = 3 + rng() * 12;
    const thick = 0.25 + rng() * 1;
    const angle = rng() * Math.PI;
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const ext = len / 2 + thick;
    paint(
      raster,
      o,
      margin,
      [cx - ext, cy - ext, cx + ext, cy + ext],
      20 + rng() * 215,
      (x, y) => {
        const along = (x - cx) * c + (y - cy) * s;
        const across = -(x - cx) * s + (y - cy) * c;
        return Math.abs(along) <= len / 2 && Math.abs(across) <= thick / 2;
      }
    );
  }
  const sigma = options.opticalSigma ?? 0.5;
  return {
    width,
    height,
    oversample: o,
    margin,
    raster: sigma > 0 ? gaussianBlur(raster, sigma * o) : raster,
  };
}

/** The scene's value at a point in frame coordinates. */
function sceneValue(scene: SyntheticScene, x: number, y: number): number {
  return sampleBilinear(
    scene.raster,
    (x + scene.margin) * scene.oversample,
    (y + scene.margin) * scene.oversample
  );
}

export interface RenderOptions {
  /** Frame to scene: pixel point p shows the scene at T(p). */
  readonly toScene: BurstTransform;
  /** Output pixels per frame pixel (default 1). */
  readonly scale?: number;
  /** Area samples per pixel edge (default 4). */
  readonly subsamples?: number;
  /** Motion blur length in frame pixels (default 0) and direction. */
  readonly blurLength?: number;
  readonly blurAngle?: number;
  readonly noiseSigma?: number;
  /** Required when `noiseSigma > 0`, so every frame is repeatable. */
  readonly rng?: () => number;
  /** Round and clamp to 0-255 (default true). */
  readonly quantize?: boolean;
}

/** `RenderOptions` with every default filled in, plus the blur steps. */
interface ResolvedRender {
  readonly toScene: BurstTransform;
  readonly scale: number;
  readonly n: number;
  readonly length: number;
  readonly steps: number;
  readonly ux: number;
  readonly uy: number;
  readonly sigma: number;
  readonly rng: () => number;
  readonly quantize: boolean;
}

function noRng(): number {
  throw new RangeError('renderFrame: noiseSigma > 0 needs a seeded rng');
}

function resolveRender(options: RenderOptions): ResolvedRender {
  const length = options.blurLength ?? 0;
  const angle = options.blurAngle ?? 0;
  return {
    toScene: options.toScene,
    scale: options.scale ?? 1,
    n: options.subsamples ?? 4,
    length,
    steps: length > 0 ? Math.max(2, Math.ceil(length * 2)) : 1,
    ux: Math.cos(angle),
    uy: Math.sin(angle),
    sigma: options.noiseSigma ?? 0,
    rng: options.rng ?? noRng,
    quantize: options.quantize ?? true,
  };
}

/** Mean of the area samples and motion-blur steps of output pixel (u, v). */
function pixelMean(
  scene: SyntheticScene,
  r: ResolvedRender,
  u: number,
  v: number
): number {
  const { n, scale, steps, length } = r;
  let sum = 0;
  for (let sb = 0; sb < n; sb++) {
    for (let sa = 0; sa < n; sa++) {
      const [px, py] = applyTransform(
        r.toScene,
        (u + (sa + 0.5) / n) / scale,
        (v + (sb + 0.5) / n) / scale,
        scene.width / 2,
        scene.height / 2
      );
      for (let m = 0; m < steps; m++) {
        const t = (steps === 1 ? 0 : (m + 0.5) / steps - 0.5) * length;
        sum += sceneValue(scene, px + t * r.ux, py + t * r.uy);
      }
    }
  }
  return sum / (n * n * steps);
}

/** Add the noise, then round and clamp when quantising. */
function sensorValue(value: number, r: ResolvedRender): number {
  const noisy = r.sigma > 0 ? value + r.sigma * gauss(r.rng) : value;
  return r.quantize ? Math.min(255, Math.max(0, Math.round(noisy))) : noisy;
}

/** One camera frame of the scene. */
export function renderFrame(
  scene: SyntheticScene,
  options: RenderOptions
): FloatImage {
  const r = resolveRender(options);
  const out = createFloatImage(
    scene.width * r.scale,
    scene.height * r.scale,
    1
  );
  for (let v = 0; v < out.height; v++) {
    for (let u = 0; u < out.width; u++) {
      out.data[v * out.width + u] = sensorValue(pixelMean(scene, r, u, v), r);
    }
  }
  return out;
}

export interface BurstExperimentConfig {
  readonly width?: number;
  readonly height?: number;
  readonly frames?: number;
  /** Hand shake: frame offsets uniform over this span in pixels (default 2). */
  readonly spreadPx?: number;
  /** Roll uniform over plus or minus this (default 0.002 rad). */
  readonly maxRotationRad?: number;
  /** Longest motion blur in pixels; each frame draws its length uniformly up to it (default 1). */
  readonly blurPx?: number;
  readonly noiseSigma?: number;
  /** Pose seed shift error, Gaussian sigma in pixels (default 1). */
  readonly poseErrorPx?: number;
  /**
   * Pose seed roll error, Gaussian sigma in radians; null couples it to
   * the shift error at 0.001 rad per pixel (default null).
   */
  readonly seedRollErrorRad?: number | null;
  readonly opticalSigma?: number;
  readonly keepFraction?: number;
  readonly registration?: BurstRegistrationMode;
  readonly pixfrac?: number;
  readonly sharpenAmount?: number;
  readonly seed?: number;
}

interface Score {
  readonly psnr: number;
  readonly ssim: number;
}

export interface BurstExperimentResult {
  /** Frame 0 against its own truth: a plain single shot. */
  readonly first: Score;
  /** The sharpest frame (the merge's reference): selection alone. */
  readonly single: Score;
  readonly merged1x: Score;
  /** Bicubic 2x of the sharpest frame against the 2x truth. */
  readonly bicubic2x: Score;
  readonly drizzle2x: Score;
  /**
   * RMS placement error of the kept frames at the image centre, pixels.
   * Blind to roll error, which moves pixels in proportion to their radius.
   */
  readonly registrationErrorPx: number;
  /** The same at the four image corners, where roll error shows in full. */
  readonly cornerErrorPx: number;
  readonly kept: number;
  readonly mergeMs1x: number;
  readonly mergeMs2x: number;
}

const sceneCache = new Map<string, SyntheticScene>();

function cachedScene(
  width: number,
  height: number,
  opticalSigma: number,
  seed: number
): SyntheticScene {
  const key = `${width}x${height}:${opticalSigma}:${seed}`;
  let scene = sceneCache.get(key);
  if (!scene) {
    if (sceneCache.size > 8) sceneCache.clear();
    scene = makeScene({ width, height, opticalSigma, seed });
    sceneCache.set(key, scene);
  }
  return scene;
}

function score(image: FloatImage, truth: FloatImage, margin: number): Score {
  return {
    psnr: psnr(image, truth, { margin }),
    ssim: ssim(image, truth, { margin }),
  };
}

const EXPERIMENT_DEFAULTS: Required<BurstExperimentConfig> = {
  width: 96,
  height: 96,
  frames: 8,
  spreadPx: 2,
  maxRotationRad: 0.002,
  blurPx: 1,
  noiseSigma: 3,
  poseErrorPx: 1,
  seedRollErrorRad: null,
  opticalSigma: 0.5,
  keepFraction: 0.5,
  registration: 'pose-seeded',
  pixfrac: 0.7,
  sharpenAmount: 0,
  seed: 1,
};

/** The config with its defaults; a key given as `undefined` keeps the default. */
function resolveExperiment(
  config: BurstExperimentConfig
): Required<BurstExperimentConfig> {
  const given = Object.fromEntries(
    Object.entries(config).filter(([, v]) => v !== undefined)
  ) as Partial<BurstExperimentConfig>;
  return { ...EXPERIMENT_DEFAULTS, ...given };
}

/** Render the burst: per frame its true transform, its image and a pose seed with error. */
function renderBurst(
  scene: SyntheticScene,
  rng: () => number,
  c: Required<BurstExperimentConfig>
): { truths: BurstTransform[]; frames: BurstFrame[] } {
  const truths: BurstTransform[] = [];
  const frames: BurstFrame[] = [];
  const rollError = c.seedRollErrorRad ?? 0.001 * c.poseErrorPx;
  for (let k = 0; k < c.frames; k++) {
    const truth = {
      dx: (rng() - 0.5) * c.spreadPx,
      dy: (rng() - 0.5) * c.spreadPx,
      rotationRad: (rng() - 0.5) * 2 * c.maxRotationRad,
    };
    truths.push(truth);
    const image = renderFrame(scene, {
      toScene: truth,
      blurLength: c.blurPx * rng(),
      blurAngle: rng() * Math.PI,
      noiseSigma: c.noiseSigma,
      rng,
    });
    frames.push({
      image,
      seed: {
        dx: truth.dx + c.poseErrorPx * gauss(rng),
        dy: truth.dy + c.poseErrorPx * gauss(rng),
        rotationRad: truth.rotationRad + rollError * gauss(rng),
      },
    });
  }
  return { truths, frames };
}

/**
 * RMS placement error of the merged frames (the reference left out), in
 * pixels, at the image centre and at the four corners. Roll moves a pixel
 * in proportion to its distance from the centre, so only the corners show
 * a roll error.
 */
function placementError(
  merged: MergeBurstResult,
  truths: readonly BurstTransform[],
  width: number,
  height: number
): { centre: number; corners: number } {
  const ref = merged.reference;
  const cx = width / 2;
  const cy = height / 2;
  const corners = [
    [0, 0],
    [width, 0],
    [0, height],
    [width, height],
  ] as const;
  let centreSq = 0;
  let cornerSq = 0;
  let placed = 0;
  for (const f of merged.frames) {
    if (f.index === ref) continue;
    const rel = relativeTransform(truths[f.index]!, truths[ref]!);
    centreSq += (f.transform.dx - rel.dx) ** 2 + (f.transform.dy - rel.dy) ** 2;
    for (const [x, y] of corners) {
      const [ax, ay] = applyTransform(f.transform, x, y, cx, cy);
      const [bx, by] = applyTransform(rel, x, y, cx, cy);
      cornerSq += ((ax - bx) ** 2 + (ay - by) ** 2) / corners.length;
    }
    placed += 1;
  }
  if (placed === 0) return { centre: 0, corners: 0 };
  return {
    centre: Math.sqrt(centreSq / placed),
    corners: Math.sqrt(cornerSq / placed),
  };
}

/** Render a burst, merge it at 1x and 2x and score everything against the truth. */
export function runBurstExperiment(
  config: BurstExperimentConfig = {}
): BurstExperimentResult {
  const c = resolveExperiment(config);
  const rng = mulberry32(c.seed * 7919 + 13);
  const scene = cachedScene(c.width, c.height, c.opticalSigma, c.seed);
  const { truths, frames } = renderBurst(scene, rng, c);
  const options = {
    keepFraction: c.keepFraction,
    registration: c.registration,
    pixfrac: c.pixfrac,
    sharpenAmount: c.sharpenAmount,
  };
  const m1 = mergeBurst(frames, { ...options, scale: 1 });
  const m2 = mergeBurst(frames, { ...options, scale: 2 });
  const ref = m1.reference;
  const truth1 = renderFrame(scene, { toScene: truths[ref]!, quantize: false });
  const truth2 = renderFrame(scene, {
    toScene: truths[ref]!,
    scale: 2,
    subsamples: 2,
    quantize: false,
  });
  const truth0 = renderFrame(scene, { toScene: truths[0]!, quantize: false });
  const placement = placementError(m1, truths, c.width, c.height);
  return {
    first: score(frames[0]!.image, truth0, 8),
    single: score(frames[ref]!.image, truth1, 8),
    merged1x: score(m1.image, truth1, 8),
    bicubic2x: score(resizeBicubic(frames[ref]!.image, 2), truth2, 16),
    drizzle2x: score(m2.image, truth2, 16),
    registrationErrorPx: placement.centre,
    cornerErrorPx: placement.corners,
    kept: m1.kept.length,
    mergeMs1x: m1.timingsMs.total,
    mergeMs2x: m2.timingsMs.total,
  };
}
