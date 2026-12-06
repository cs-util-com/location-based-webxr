/**
 * Test-only: a smooth analytic texture and a renderer that samples it under
 * a known transform, so registration and merge tests have an exact ground
 * truth without a raster. Frequencies stay below 0.25 cycles per pixel, so
 * point sampling does not alias.
 */
import { createFloatImage, type FloatImage } from './burst-image.js';
import { applyTransform, type BurstTransform } from './burst-transform.js';

/**
 * Many waves in spread directions, amplitude falling with frequency like a
 * natural image, so the spectrum is broadband: a handful of pure tones
 * would make phase correlation ill-posed (window leakage dominates the
 * whitened spectrum), which no real scene does.
 */
const WAVES: ReadonlyArray<readonly [number, number, number, number]> = (() => {
  const rng = seededRandom(12345);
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
export function textureAt(x: number, y: number, phaseShift = 0): number {
  let v = 128;
  for (const [a, kx, ky, p] of WAVES) {
    v += a * Math.sin(kx * x + ky * y + p + phaseShift);
  }
  return v;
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
  const img = createFloatImage(width, height, 1);
  const sigma = options.noiseSigma ?? 0;
  const rng = options.rng ?? Math.random;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [sx, sy] = applyTransform(
        toScene,
        x + 0.5,
        y + 0.5,
        width / 2,
        height / 2
      );
      let v = textureAt(sx, sy, options.phaseShift);
      if (sigma > 0) {
        const u1 = Math.max(rng(), 1e-12);
        const u2 = rng();
        v += sigma * Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
      }
      img.data[y * width + x] = v;
    }
  }
  return img;
}

/** A small deterministic PRNG (mulberry32) for repeatable tests. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
