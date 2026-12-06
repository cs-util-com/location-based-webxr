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
import { mergeBurst, type BurstRegistrationMode } from './burst-pipeline.js';
import { seededRandom } from './burst-test-texture.js';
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
  const rng = seededRandom(options.seed ?? 1);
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
export function sceneValue(
  scene: SyntheticScene,
  x: number,
  y: number
): number {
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
  readonly rng?: () => number;
  /** Round and clamp to 0-255 (default true). */
  readonly quantize?: boolean;
}

/** One camera frame of the scene. */
export function renderFrame(
  scene: SyntheticScene,
  options: RenderOptions
): FloatImage {
  const scale = options.scale ?? 1;
  const n = options.subsamples ?? 4;
  const length = options.blurLength ?? 0;
  const steps = length > 0 ? Math.max(2, Math.ceil(length * 2)) : 1;
  const ux = Math.cos(options.blurAngle ?? 0);
  const uy = Math.sin(options.blurAngle ?? 0);
  const sigma = options.noiseSigma ?? 0;
  const rng = options.rng ?? Math.random;
  const quantize = options.quantize ?? true;
  const cx = scene.width / 2;
  const cy = scene.height / 2;
  const out = createFloatImage(scene.width * scale, scene.height * scale, 1);
  const count = n * n * steps;
  for (let v = 0; v < out.height; v++) {
    for (let u = 0; u < out.width; u++) {
      let sum = 0;
      for (let sb = 0; sb < n; sb++) {
        for (let sa = 0; sa < n; sa++) {
          const [px, py] = applyTransform(
            options.toScene,
            (u + (sa + 0.5) / n) / scale,
            (v + (sb + 0.5) / n) / scale,
            cx,
            cy
          );
          for (let m = 0; m < steps; m++) {
            const t = (steps === 1 ? 0 : (m + 0.5) / steps - 0.5) * length;
            sum += sceneValue(scene, px + t * ux, py + t * uy);
          }
        }
      }
      let value = sum / count;
      if (sigma > 0) value += sigma * gauss(rng);
      out.data[v * out.width + u] = quantize
        ? Math.min(255, Math.max(0, Math.round(value)))
        : value;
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
  /** Pose seed error, Gaussian sigma in pixels (rotation 0.001 rad per pixel) (default 1). */
  readonly poseErrorPx?: number;
  readonly opticalSigma?: number;
  readonly keepFraction?: number;
  readonly registration?: BurstRegistrationMode;
  readonly pixfrac?: number;
  readonly sharpenAmount?: number;
  readonly seed?: number;
}

export interface Score {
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
  /** RMS placement error of the kept frames at the image centre, pixels. */
  readonly registrationErrorPx: number;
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

/** Render a burst, merge it at 1x and 2x and score everything against the truth. */
export function runBurstExperiment(
  config: BurstExperimentConfig = {}
): BurstExperimentResult {
  const width = config.width ?? 96;
  const height = config.height ?? 96;
  const count = config.frames ?? 8;
  const spread = config.spreadPx ?? 2;
  const maxRot = config.maxRotationRad ?? 0.002;
  const blur = config.blurPx ?? 1;
  const poseError = config.poseErrorPx ?? 1;
  const seed = config.seed ?? 1;
  const rng = seededRandom(seed * 7919 + 13);
  const scene = cachedScene(width, height, config.opticalSigma ?? 0.5, seed);
  const truths: BurstTransform[] = [];
  const frames = [];
  for (let k = 0; k < count; k++) {
    const truth = {
      dx: (rng() - 0.5) * spread,
      dy: (rng() - 0.5) * spread,
      rotationRad: (rng() - 0.5) * 2 * maxRot,
    };
    truths.push(truth);
    const image = renderFrame(scene, {
      toScene: truth,
      blurLength: blur * rng(),
      blurAngle: rng() * Math.PI,
      noiseSigma: config.noiseSigma ?? 3,
      rng,
    });
    frames.push({
      image,
      seed: {
        dx: truth.dx + poseError * gauss(rng),
        dy: truth.dy + poseError * gauss(rng),
        rotationRad: truth.rotationRad + 0.001 * poseError * gauss(rng),
      },
    });
  }
  const options = {
    keepFraction: config.keepFraction ?? 0.5,
    registration: config.registration ?? 'pose-seeded',
    pixfrac: config.pixfrac ?? 0.7,
    sharpenAmount: config.sharpenAmount ?? 0,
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
  let sq = 0;
  let placed = 0;
  for (const f of m1.frames) {
    if (f.index === ref) continue;
    const rel = relativeTransform(truths[f.index]!, truths[ref]!);
    sq += (f.transform.dx - rel.dx) ** 2 + (f.transform.dy - rel.dy) ** 2;
    placed += 1;
  }
  return {
    first: score(frames[0]!.image, truth0, 8),
    single: score(frames[ref]!.image, truth1, 8),
    merged1x: score(m1.image, truth1, 8),
    bicubic2x: score(resizeBicubic(frames[ref]!.image, 2), truth2, 16),
    drizzle2x: score(m2.image, truth2, 16),
    registrationErrorPx: placed > 0 ? Math.sqrt(sq / placed) : 0,
    kept: m1.kept.length,
    mergeMs1x: m1.timingsMs.total,
    mergeMs2x: m2.timingsMs.total,
  };
}
