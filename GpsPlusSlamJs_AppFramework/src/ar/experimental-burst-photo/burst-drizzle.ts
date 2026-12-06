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

function check(ok: boolean, message: string): void {
  if (!ok) throw new RangeError(`drizzle: ${message}`);
}

function sameShape(
  img: FloatImage,
  width: number,
  height: number,
  channels: number
): boolean {
  return (
    img.width === width && img.height === height && img.channels === channels
  );
}

function validateInput(
  input: DrizzleInput,
  o: DrizzleOptions,
  channels: number
): void {
  const { image, transform } = input;
  check(
    sameShape(image, o.width, o.height, channels),
    `every input must be ${o.width}x${o.height}x${channels}, got ${image.width}x${image.height}x${image.channels}`
  );
  const weight = input.weight ?? 1;
  const gain = input.gain ?? 1;
  const values = [transform.dx, transform.dy, transform.rotationRad];
  check(
    [...values, weight, gain].every(Number.isFinite) && weight >= 0,
    'transform, weight and gain must be finite, weight not negative'
  );
}

function validate(inputs: readonly DrizzleInput[], o: DrizzleOptions): number {
  check(inputs.length > 0, 'no inputs');
  check(
    Number.isInteger(o.scale) && o.scale >= 1 && o.scale <= 8,
    `scale must be an integer 1..8, got ${o.scale}`
  );
  check(
    o.pixfrac > 0 && o.pixfrac <= 1,
    `pixfrac must be in (0, 1], got ${o.pixfrac}`
  );
  const channels = inputs[0]!.image.channels;
  for (const input of inputs) validateInput(input, o, channels);
  const fill = o.fill;
  check(
    !fill || sameShape(fill, o.width * o.scale, o.height * o.scale, channels),
    'fill must have the output size and channels'
  );
  return channels;
}

/** The output accumulator: value sums and summed drop weights per output pixel. */
interface Grid {
  readonly ow: number;
  readonly oh: number;
  readonly channels: number;
  readonly acc: Float64Array;
  readonly weights: Float32Array;
}

/**
 * Add one square drop centred at (qx, qy) in output pixels, `half` its
 * half edge, to every output pixel it overlaps, by overlap area.
 */
function addDrop(
  grid: Grid,
  qx: number,
  qy: number,
  half: number,
  weight: number,
  values: readonly number[]
): void {
  const { ow, oh, channels, acc, weights } = grid;
  const xa = qx - half;
  const xb = qx + half;
  const ya = qy - half;
  const yb = qy + half;
  const u0 = Math.max(0, Math.floor(xa));
  const u1 = Math.min(ow - 1, Math.ceil(xb) - 1);
  const v0 = Math.max(0, Math.floor(ya));
  const v1 = Math.min(oh - 1, Math.ceil(yb) - 1);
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
        acc[o * channels + ch] = acc[o * channels + ch]! + w * values[ch]!;
      }
    }
  }
}

/** Drop every pixel of one input onto the grid. */
function drizzleInput(
  grid: Grid,
  input: DrizzleInput,
  scale: number,
  half: number
): void {
  const weight = input.weight ?? 1;
  if (weight === 0) return;
  const gain = input.gain ?? 1;
  const { width, height, channels, data } = input.image;
  const cx = width / 2;
  const cy = height / 2;
  const values = new Array<number>(channels);
  for (let j = 0; j < height; j++) {
    for (let i = 0; i < width; i++) {
      const [rx, ry] = applyTransform(
        input.transform,
        i + 0.5,
        j + 0.5,
        cx,
        cy
      );
      const src = (j * width + i) * channels;
      for (let ch = 0; ch < channels; ch++) {
        values[ch] = gain * data[src + ch]!;
      }
      addDrop(grid, rx * scale, ry * scale, half, weight, values);
    }
  }
}

/** Weighted mean per output pixel; the fill (or 0) where no drop landed. */
function normalise(grid: Grid, fill: FloatImage | undefined): FloatImage {
  const { ow, oh, channels, acc, weights } = grid;
  const image = createFloatImage(ow, oh, channels);
  for (let o = 0; o < ow * oh; o++) {
    const w = weights[o]!;
    for (let ch = 0; ch < channels; ch++) {
      const k = o * channels + ch;
      image.data[k] = w > 0 ? acc[k]! / w : fill ? fill.data[k]! : 0;
    }
  }
  return image;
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
  const grid: Grid = {
    ow,
    oh,
    channels,
    acc: new Float64Array(ow * oh * channels),
    weights: new Float32Array(ow * oh),
  };
  const half = (pixfrac * scale) / 2;
  for (const input of inputs) drizzleInput(grid, input, scale, half);
  return { image: normalise(grid, fill), weights: grid.weights };
}
