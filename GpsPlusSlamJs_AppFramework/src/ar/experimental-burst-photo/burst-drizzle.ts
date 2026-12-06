/**
 * EXPERIMENTAL burst photo merge: the drizzle merge (variable-pixel linear
 * reconstruction, from astronomy). Every input pixel shrinks to a square
 * drop of `pixfrac` times its size, is placed in the reference through its
 * frame's transform, and adds its value to the output pixels it overlaps,
 * weighted by the overlap area, on a grid `scale` times finer.
 *
 * Sidecar: `burst-drizzle.ts.md`.
 */

import { createFloatImage, type FloatImage } from './burst-image.js';
import { applyTransform, type BurstTransform } from './burst-transform.js';

export interface DrizzleInput {
  readonly image: FloatImage;
  /** Frame to reference. */
  readonly transform: BurstTransform;
  /** Frame weight, default 1; 0 leaves the frame out. */
  readonly weight?: number;
  /** Factor on every value (exposure match), default 1. */
  readonly gain?: number;
}

export interface DrizzleOptions {
  /** Reference size; every input must have it. */
  readonly width: number;
  readonly height: number;
  /** Output pixels per reference pixel, an integer 1..8. */
  readonly scale: number;
  /** Drop edge as a fraction of an input pixel, in (0, 1]. */
  readonly pixfrac: number;
  /** Output-size image whose values fill output pixels no drop reached. */
  readonly fill?: FloatImage;
}

export interface DrizzleResult {
  readonly image: FloatImage;
  /** Summed drop weight per output pixel (0 where the fill was used). */
  readonly weights: Float32Array;
}

function validate(inputs: readonly DrizzleInput[], o: DrizzleOptions): number {
  if (inputs.length === 0) throw new RangeError('drizzle: no inputs');
  if (!Number.isInteger(o.scale) || o.scale < 1 || o.scale > 8) {
    throw new RangeError(
      `drizzle: scale must be an integer 1..8, got ${o.scale}`
    );
  }
  if (!(o.pixfrac > 0 && o.pixfrac <= 1)) {
    throw new RangeError(
      `drizzle: pixfrac must be in (0, 1], got ${o.pixfrac}`
    );
  }
  const channels = inputs[0]!.image.channels;
  for (const input of inputs) {
    const { image, transform } = input;
    if (
      image.width !== o.width ||
      image.height !== o.height ||
      image.channels !== channels
    ) {
      throw new RangeError(
        `drizzle: every input must be ${o.width}x${o.height}x${channels}, got ${image.width}x${image.height}x${image.channels}`
      );
    }
    if (
      !Number.isFinite(transform.dx) ||
      !Number.isFinite(transform.dy) ||
      !Number.isFinite(transform.rotationRad) ||
      !Number.isFinite(input.weight ?? 1) ||
      !Number.isFinite(input.gain ?? 1) ||
      (input.weight ?? 1) < 0
    ) {
      throw new RangeError(
        'drizzle: transform, weight and gain must be finite, weight not negative'
      );
    }
  }
  const fill = o.fill;
  if (
    fill &&
    (fill.width !== o.width * o.scale ||
      fill.height !== o.height * o.scale ||
      fill.channels !== channels)
  ) {
    throw new RangeError(
      'drizzle: fill must have the output size and channels'
    );
  }
  return channels;
}

/**
 * Merge `inputs` onto the reference grid at `scale`. Throws `RangeError`
 * for no input, a scale or pixfrac out of range, an input of another size
 * or channel count, a non-finite transform, weight or gain, a negative
 * weight, or a fill of the wrong size.
 */
export function drizzle(
  inputs: readonly DrizzleInput[],
  options: DrizzleOptions
): DrizzleResult {
  const channels = validate(inputs, options);
  const { width, height, scale, pixfrac, fill } = options;
  const ow = width * scale;
  const oh = height * scale;
  const acc = new Float64Array(ow * oh * channels);
  const weights = new Float32Array(ow * oh);
  const half = (pixfrac * scale) / 2;
  const cx = width / 2;
  const cy = height / 2;
  for (const input of inputs) {
    const weight = input.weight ?? 1;
    if (weight === 0) continue;
    const gain = input.gain ?? 1;
    const { data } = input.image;
    for (let j = 0; j < height; j++) {
      for (let i = 0; i < width; i++) {
        const [rx, ry] = applyTransform(
          input.transform,
          i + 0.5,
          j + 0.5,
          cx,
          cy
        );
        const qx = rx * scale;
        const qy = ry * scale;
        const xa = qx - half;
        const xb = qx + half;
        const ya = qy - half;
        const yb = qy + half;
        const u0 = Math.max(0, Math.floor(xa));
        const u1 = Math.min(ow - 1, Math.ceil(xb) - 1);
        const v0 = Math.max(0, Math.floor(ya));
        const v1 = Math.min(oh - 1, Math.ceil(yb) - 1);
        if (u0 > u1 || v0 > v1) continue;
        const src = (j * width + i) * channels;
        for (let v = v0; v <= v1; v++) {
          const oy = Math.min(v + 1, yb) - Math.max(v, ya);
          if (oy <= 0) continue;
          for (let u = u0; u <= u1; u++) {
            const ox = Math.min(u + 1, xb) - Math.max(u, xa);
            if (ox <= 0) continue;
            const w = ox * oy * weight;
            const o = v * ow + u;
            weights[o] = weights[o]! + w;
            for (let ch = 0; ch < channels; ch++) {
              acc[o * channels + ch] =
                acc[o * channels + ch]! + w * gain * data[src + ch]!;
            }
          }
        }
      }
    }
  }
  const image = createFloatImage(ow, oh, channels);
  for (let o = 0; o < ow * oh; o++) {
    const w = weights[o]!;
    for (let ch = 0; ch < channels; ch++) {
      const k = o * channels + ch;
      image.data[k] = w > 0 ? acc[k]! / w : fill ? fill.data[k]! : 0;
    }
  }
  return { image, weights };
}
