/**
 * The value noise the water polish compiles into its shader, held as text.
 *
 * Why this file matters: the gusts and anti-tiling tricks read an
 * integer-hash value noise whose GLSL no other water test names, so a change
 * to that chunk (a constant, an operator, the hash's offset) would change the
 * look of every polished water with every other test still green. The chunk
 * is shared with other shaders, so a change made for one of them would
 * reach the water too; this test holds the water's chunk as a literal, so
 * such a change is a deliberate edit here.
 */
import { describe, expect, it } from 'vitest';

import { buildWaterPolish } from './water-polish.js';

/** The water's noise chunk, verbatim: the text its look is tuned against. */
const WATER_NOISE_GLSL = `float waterPolishHash(vec2 cell) {
  uvec2 c = uvec2(ivec2(cell) + ivec2(65536));
  uint h = (c.x * 0x8da6b343u) ^ (c.y * 0xd8163841u);
  h ^= h >> 15u; h *= 0x2c1b3c6du; h ^= h >> 12u; h *= 0x297a2d39u; h ^= h >> 15u;
  return float(h) * (2.0 / 4294967295.0) - 1.0;
}
float waterPolishNoise(vec2 x) {
  vec2 i = floor(x);
  vec2 f = x - i;
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = waterPolishHash(i);
  float b = waterPolishHash(i + vec2(1.0, 0.0));
  float c = waterPolishHash(i + vec2(0.0, 1.0));
  float d = waterPolishHash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}`;

/** How often `needle` occurs in `text`. */
const count = (text: string, needle: string) => text.split(needle).length - 1;

describe('the water polish noise chunk', () => {
  // WHY THIS TEST MATTERS: each trick that reads the noise must compile the
  // judged chunk exactly once (twice would be a GLSL redefinition error).
  it.each([
    ['gusts', { gusts: true }],
    ['antiTiling', { antiTiling: true }],
    ['both', { gusts: true, antiTiling: true }],
  ])('%s compiles the judged noise text once', (_name, flags) => {
    const { declarations } = buildWaterPolish(flags);
    expect(count(declarations, WATER_NOISE_GLSL)).toBe(1);
  });

  // WHY THIS TEST MATTERS: the tricks that never read the noise must not pay
  // for it, so their programs stay the ones measured without it.
  it('is left out when no trick reads it', () => {
    const { declarations } = buildWaterPolish({
      lostVariance: true,
      sunSize: true,
      fresnelDamp: true,
      body: true,
    });
    expect(declarations).not.toContain('waterPolishNoise');
    expect(declarations).not.toContain('waterPolishHash');
  });
});
