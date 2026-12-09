/**
 * Test-only: a smooth analytic texture and a renderer that samples it under
 * a known transform, so registration and merge tests have an exact ground
 * truth without a raster. Frequencies stay below 0.25 cycles per pixel, so
 * point sampling does not alias.
 */
import { mulberry32 } from '../../utils/mulberry32.js';
import { createFloatImage, type FloatImage } from './burst-image.js';
import { applyTransform, type BurstTransform } from './burst-transform.js';

/**
 * Many waves in spread directions, amplitude falling with frequency like a
 * natural image, so the spectrum is broadband: a handful of pure tones
 * would make phase correlation ill-posed (window leakage dominates the
 * whitened spectrum), which no real scene does.
 */
const WAVES: ReadonlyArray<readonly [number, number, number, number]> = (() => {
  const rng = mulberry32(12345);
  const out: [number, number, number, number][] = [];
  const count = 96;
  for (let i = 0; i < count; i++) {
    // radius 0.05..1.4 rad per pixel (below 0.25 cycles per pixel)
    const r = 0.05 * Math.pow(1.4 / 0.05, (i + rng()) / count);
    const angle = rng() * Math.PI;
    out.push([
      5 / Math.sqrt(r * 4),
      r * Math.cos(angle),
      r * Math.sin(angle),
      rng() * 2 * Math.PI,
    ]);
  }
  return out;
})();

/** The texture's value at the continuous point (x, y), about 0-255. */
function textureAt(x: number, y: number, phaseShift = 0): number {
  let v = 128;
  for (const [a, kx, ky, p] of WAVES) {
    v += a * Math.sin(kx * x + ky * y + p + phaseShift);
  }
  return v;
}

/**
 * A smooth shift field, up to about 2.5 px, that a frame can be rendered
 * through: a quarter period across a 256 px frame, so evaluated at twice
 * the coordinates it bends a frame by half a period, which a homography
 * cannot hold.
 */
export function smoothShiftField(x: number, y: number): [number, number] {
  const k = (2 * Math.PI) / 1024;
  return [
    2 * Math.sin(k * x + 0.5) + 0.5 * Math.sin(k * y),
    1.5 * Math.cos(k * (x + y)),
  ];
}

function noiseNeedsRng(): number {
  throw new RangeError('renderTexture: noiseSigma > 0 needs a seeded rng');
}

/**
 * A `width` x `height` one-channel frame whose pixel centre p shows the
 * texture at `toScene(p)`, plus optional Gaussian noise from `rng`.
 */
export function renderTexture(
  width: number,
  height: number,
  toScene: BurstTransform,
  options: { noiseSigma?: number; rng?: () => number; phaseShift?: number } = {}
): FloatImage {
  return renderTextureMapped(
    width,
    height,
    (x, y) => applyTransform(toScene, x, y, width / 2, height / 2),
    options
  );
}

/**
 * A `width` x `height` one-channel frame whose pixel centre p shows the
 * texture at `toScene(p)` for any point map (a homography, a smooth local
 * shift field), plus optional Gaussian noise from `rng`.
 */
export function renderTextureMapped(
  width: number,
  height: number,
  toScene: (x: number, y: number) => readonly [number, number],
  options: { noiseSigma?: number; rng?: () => number; phaseShift?: number } = {}
): FloatImage {
  const img = createFloatImage(width, height, 1);
  const sigma = options.noiseSigma ?? 0;
  const draw = options.rng ?? noiseNeedsRng;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [sx, sy] = toScene(x + 0.5, y + 0.5);
      let v = textureAt(sx, sy, options.phaseShift);
      if (sigma > 0) {
        const u1 = Math.max(draw(), 1e-12);
        const u2 = draw();
        v += sigma * Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
      }
      img.data[y * width + x] = v;
    }
  }
  return img;
}

/** Error function (Abramowitz and Stegun 7.1.26, error under 1.5e-7). */
function erf(x: number): number {
  const s = Math.sign(x);
  const a = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * a);
  const y =
    1 -
    ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) *
      t +
      0.254829592) *
      t *
      Math.exp(-a * a);
  return s * y;
}

/** Discs of the disc scene, for a 256 px frame: centre x, y, radius, grey value. */
const DISCS: ReadonlyArray<readonly [number, number, number, number]> = [
  [60, 60, 34, 200],
  [190, 70, 40, 30],
  [80, 190, 38, 170],
  [185, 185, 30, 60],
  [128, 128, 14, 230],
];

/**
 * A scene for the quality numbers: a shallow ramp (flat for the noise
 * estimate) with five discs whose edges are a Gaussian blur of
 * `edgeSigma` px, so their 10-90 % width is 2.563 * edgeSigma. Laid out
 * for 256 px and scaled to `width`. Pixel centre p shows the scene at
 * `toScene(p)`; Gaussian noise from `rng` as in `renderTextureMapped`.
 */
export function renderDiscScene(
  width: number,
  height: number,
  toScene: (x: number, y: number) => readonly [number, number],
  options: { edgeSigma?: number; noiseSigma?: number; rng?: () => number } = {}
): FloatImage {
  const img = createFloatImage(width, height, 1);
  const edge = (options.edgeSigma ?? 1) * Math.SQRT2;
  const sigma = options.noiseSigma ?? 0;
  const draw = options.rng ?? noiseNeedsRng;
  const k = width / 256;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [sx, sy] = toScene(x + 0.5, y + 0.5);
      let v = 110 + 0.05 * sx - 0.03 * sy;
      for (const [cx, cy, r, value] of DISCS) {
        const d = Math.hypot(sx - k * cx, sy - k * cy);
        v += (value - v) * 0.5 * (1 + erf((k * r - d) / edge));
      }
      if (sigma > 0) {
        const u1 = Math.max(draw(), 1e-12);
        v +=
          sigma * Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * draw());
      }
      img.data[y * width + x] = v;
    }
  }
  return img;
}
