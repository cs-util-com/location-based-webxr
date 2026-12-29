/**
 * The framework's integer-hash value noise: a GLSL chunk with no texture,
 * the CPU twin of its hash and of its periodic form, and the per-octave
 * anti-aliasing fade.
 *
 * WHY ONE MODULE. Every shader that needs a cheap, texture-free noise (the
 * water polish's gusts and anti-tiling mask, the painted ground's mottling)
 * compiles the same chunk, and every CPU check of such a shader needs the
 * same arithmetic. Two copies would drift: one gets a fix, the other keeps
 * the bug, and a CPU check then compares against something the GPU never
 * draws.
 *
 * THE HASH. The cell index plus 65536, as two 32-bit unsigned integers,
 * multiplied by odd constants and mixed by xor-shifts (a murmur-style
 * finaliser), mapped to [-1, 1]. The twin wraps each product with
 * `Math.imul` and `>>> 0`, which is exactly the GPU's `uint` arithmetic.
 * The `+ 65536` keeps cells down to -65536 non-negative before the unsigned
 * conversion.
 *
 * THE NOISE. Bilinear interpolation of the four corner hashes with a
 * smoothstep weight (`f * f * (3 - 2f)`), so the value is continuous with a
 * continuous gradient, bounded by 3 per cell along each axis.
 *
 * @see hash-noise.ts.md
 */
import { glslFloat } from '../utils/glsl-float.js';
import { positiveMod } from '../utils/positive-mod.js';
import { smoothstep } from '../utils/smoothstep.js';

/**
 * The per-octave anti-aliasing fade: an octave is whole while the pixel's
 * footprint is at most `startRatio` of its cell, and gone (its mean, 0) from
 * `endRatio` cells. The live clouds' swept rule (cloud-live-noise.ts), held
 * equal to it by a test.
 */
export const HASH_NOISE_FADE = { startRatio: 0.5, endRatio: 4 } as const;

const IDENTIFIER = /^(?!gl_)[A-Za-z_][A-Za-z0-9_]*$/;

/** RangeError unless `prefix` can start a GLSL identifier of our own. */
function checkPrefix(prefix: string): void {
  if (!IDENTIFIER.test(prefix)) {
    throw new RangeError(
      `a noise prefix must be a GLSL identifier not starting with gl_, got "${prefix}"`
    );
  }
}

/**
 * The hash and the value noise as GLSL: `float <prefix>Hash(vec2 cell)` in
 * [-1, 1] for an integer-valued cell, and `float <prefix>Noise(vec2 x)` in
 * [-1, 1]. Needs GLSL ES 3.00 (`uint`). RangeError for a bad prefix.
 */
export function hashNoiseGlsl(prefix: string): string {
  checkPrefix(prefix);
  return `float ${prefix}Hash(vec2 cell) {
  uvec2 c = uvec2(ivec2(cell) + ivec2(65536));
  uint h = (c.x * 0x8da6b343u) ^ (c.y * 0xd8163841u);
  h ^= h >> 15u; h *= 0x2c1b3c6du; h ^= h >> 12u; h *= 0x297a2d39u; h ^= h >> 15u;
  return float(h) * (2.0 / 4294967295.0) - 1.0;
}
float ${prefix}Noise(vec2 x) {
  vec2 i = floor(x);
  vec2 f = x - i;
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = ${prefix}Hash(i);
  float b = ${prefix}Hash(i + vec2(1.0, 0.0));
  float c = ${prefix}Hash(i + vec2(0.0, 1.0));
  float d = ${prefix}Hash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}`;
}

/**
 * Two independent noises for the price of one: `vec2 <prefix>Noise2(vec2 x)`, each in [-1, 1], from the
 * high and the low 16 bits of the same four corner hashes. For a noise that
 * bends or scales something; 65536 steps are too coarse for a height.
 */
export function hashNoise2Glsl(prefix: string): string {
  checkPrefix(prefix);
  return `vec2 ${prefix}Hash2(uvec2 c) {
  uint h = c.x ^ c.y;
  h ^= h >> 15u; h *= 0x2c1b3c6du; h ^= h >> 12u; h *= 0x297a2d39u; h ^= h >> 15u;
  return vec2(float(h >> 16u), float(h & 0xffffu)) * (2.0 / 65535.0) - 1.0;
}
vec2 ${prefix}Noise2(vec2 x) {
  vec2 i = floor(x);
  vec2 f = x - i;
  vec2 u = f * f * (3.0 - 2.0 * f);
  uvec2 c = uvec2(ivec2(i) + ivec2(65536)) * uvec2(0x8da6b343u, 0xd8163841u);
  uvec2 e = c + uvec2(0x8da6b343u, 0xd8163841u);
  return mix(
    mix(${prefix}Hash2(c), ${prefix}Hash2(uvec2(e.x, c.y)), u.x),
    mix(${prefix}Hash2(uvec2(c.x, e.y)), ${prefix}Hash2(e), u.x),
    u.y);
}`;
}

/**
 * The periodic noise as GLSL, after {@link hashNoiseGlsl} of the same
 * prefix: `float <prefix>NoisePeriodic(vec2 x, float period)`, the noise
 * with every cell index wrapped into [0, period). `period` must be a
 * positive whole number of cells; a power of two keeps GLSL's `mod` exact.
 */
export function hashNoisePeriodicGlsl(prefix: string): string {
  checkPrefix(prefix);
  return `float ${prefix}NoisePeriodic(vec2 x, float period) {
  vec2 i = floor(x);
  vec2 f = x - i;
  vec2 u = f * f * (3.0 - 2.0 * f);
  vec2 i0 = mod(i, period);
  vec2 i1 = mod(i + 1.0, period);
  float a = ${prefix}Hash(i0);
  float b = ${prefix}Hash(vec2(i1.x, i0.y));
  float c = ${prefix}Hash(vec2(i0.x, i1.y));
  float d = ${prefix}Hash(i1);
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}`;
}

/**
 * The octave fade as GLSL: `float <prefix>OctaveFade(float footprint, float
 * cell)`, the twin of {@link octaveFade} at {@link HASH_NOISE_FADE}.
 */
export function hashNoiseFadeGlsl(prefix: string): string {
  checkPrefix(prefix);
  return `float ${prefix}OctaveFade(float footprint, float cell) {
  return 1.0 - smoothstep(${glslFloat(HASH_NOISE_FADE.startRatio)}, ${glslFloat(HASH_NOISE_FADE.endRatio)}, footprint / cell);
}`;
}

/** The 32 bits of an integer cell that both GLSL hashes are made from. */
function hashNoiseBits(ix: number, iy: number): number {
  const cx = (ix + 65536) >>> 0;
  const cy = (iy + 65536) >>> 0;
  let h = (Math.imul(cx, 0x8da6b343) ^ Math.imul(cy, 0xd8163841)) >>> 0;
  h = (h ^ (h >>> 15)) >>> 0;
  h = Math.imul(h, 0x2c1b3c6d) >>> 0;
  h = (h ^ (h >>> 12)) >>> 0;
  h = Math.imul(h, 0x297a2d39) >>> 0;
  return (h ^ (h >>> 15)) >>> 0;
}

/** The GLSL hash of an integer cell, in [-1, 1] (twin of `<prefix>Hash`). */
export function hashNoiseHash(ix: number, iy: number): number {
  return hashNoiseBits(ix, iy) * (2 / 4294967295) - 1;
}

/** The two noises at a point (twin of `<prefix>Noise2`). */
export function hashNoise2(x: number, y: number): [number, number] {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const corners = [
    hashNoiseBits(ix, iy),
    hashNoiseBits(ix + 1, iy),
    hashNoiseBits(ix, iy + 1),
    hashNoiseBits(ix + 1, iy + 1),
  ];
  const mixed = (part: (bits: number) => number): number => {
    const [a, b, c, d] = corners.map(
      (bits) => part(bits) * (2 / 65535) - 1
    ) as [number, number, number, number];
    return interpolate(x - ix, y - iy, a, b, c, d);
  };
  return [mixed((bits) => bits >>> 16), mixed((bits) => bits & 0xffff)];
}

/** Bilinear mix of four corner values with the smoothstep weight. */
function interpolate(
  fx: number,
  fy: number,
  a: number,
  b: number,
  c: number,
  d: number
): number {
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const ab = a + (b - a) * ux;
  const cd = c + (d - c) * ux;
  return ab + (cd - ab) * uy;
}

/**
 * The value noise with every cell index wrapped into [0, periodCells), so
 * it is equal at x and x + periodCells in both axes (twin of
 * `<prefix>NoisePeriodic`). RangeError unless `periodCells` is a positive
 * integer.
 */
export function hashNoisePeriodic(
  x: number,
  y: number,
  periodCells: number
): number {
  if (!(Number.isInteger(periodCells) && periodCells > 0)) {
    throw new RangeError(
      `the period must be a positive whole number of cells, got ${periodCells}`
    );
  }
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const x0 = positiveMod(ix, periodCells);
  const y0 = positiveMod(iy, periodCells);
  const x1 = positiveMod(ix + 1, periodCells);
  const y1 = positiveMod(iy + 1, periodCells);
  return interpolate(
    x - ix,
    y - iy,
    hashNoiseHash(x0, y0),
    hashNoiseHash(x1, y0),
    hashNoiseHash(x0, y1),
    hashNoiseHash(x1, y1)
  );
}

/**
 * How much of an octave of cell `cellM` survives a pixel footprint of
 * `footprintM`: 1 up to `startRatio` cells, 0 from `endRatio` cells, a
 * smoothstep between (twin of `<prefix>OctaveFade` at the defaults).
 * RangeError for a cell that is not positive or ratios that are not
 * 0 <= start < end.
 */
export function octaveFade(
  footprintM: number,
  cellM: number,
  startRatio: number = HASH_NOISE_FADE.startRatio,
  endRatio: number = HASH_NOISE_FADE.endRatio
): number {
  if (!(cellM > 0 && Number.isFinite(cellM))) {
    throw new RangeError(`an octave's cell must be positive, got ${cellM}`);
  }
  if (!(
    startRatio >= 0 &&
    endRatio > startRatio &&
    Number.isFinite(endRatio)
  )) {
    throw new RangeError(
      `the fade must run from a ratio >= 0 to a larger finite one, got ${startRatio}, ${endRatio}`
    );
  }
  return 1 - smoothstep(startRatio, endRatio, footprintM / cellM);
}
