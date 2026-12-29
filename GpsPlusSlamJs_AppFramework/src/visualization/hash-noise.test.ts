/**
 * Tests for the shared integer-hash value noise.
 *
 * Why this file matters: the same noise runs on the GPU (the GLSL chunk) and
 * on the CPU (the twin that tests and harnesses compare pixels against). If
 * the twin's unsigned arithmetic drifts from the shader's (a signed multiply,
 * a lost wrap), every CPU check of a shader built on it checks something
 * else than what the GPU draws.
 */
import { describe, expect, it } from 'vitest';

import {
  HASH_NOISE_FADE,
  hashNoiseFadeGlsl,
  hashNoise2,
  hashNoise2Glsl,
  hashNoiseGlsl,
  hashNoiseHash,
  hashNoisePeriodic,
  hashNoisePeriodicGlsl,
  octaveFade,
} from './hash-noise.js';
import { CLOUD_LIVE_NOISE } from './atmosphere/cloud-live-noise.js';

const U32 = 0xffffffffn;

/**
 * An independent oracle of the GLSL hash in BigInt arithmetic: every
 * product reduced modulo 2^32 by hand, no Math.imul.
 */
function oracleHash(ix: number, iy: number): number {
  const cx = BigInt(ix + 65536) & U32;
  const cy = BigInt(iy + 65536) & U32;
  let h = ((cx * 0x8da6b343n) & U32) ^ ((cy * 0xd8163841n) & U32);
  h ^= h >> 15n;
  h = (h * 0x2c1b3c6dn) & U32;
  h ^= h >> 12n;
  h = (h * 0x297a2d39n) & U32;
  h ^= h >> 15n;
  return Number(h) * (2 / 4294967295) - 1;
}

describe('hashNoiseHash', () => {
  // WHY THIS TEST MATTERS: the twin must wrap every 32-bit product the way
  // the GPU's uint arithmetic does; a float64 product or a signed shift
  // gives other values for most cells, negative ones included.
  it.each([
    [0, 0],
    [1, 0],
    [0, 1],
    [17, -43],
    [-1, -1],
    [-65536, 12],
    [65535, 65535],
    [123456, -7890],
  ])('cell (%i, %i) equals the BigInt oracle', (ix, iy) => {
    expect(hashNoiseHash(ix, iy)).toBe(oracleHash(ix, iy));
  });

  // WHY THIS TEST MATTERS: the noise's [-1, 1] bound rests on the hash's,
  // and a hash that repeats between neighbours (a lost mixing step) draws
  // visible stripes instead of noise.
  it('stays in [-1, 1] and differs between neighbouring cells', () => {
    const values = new Set<number>();
    for (let i = -20; i < 20; i++) {
      for (let j = -20; j < 20; j++) {
        const v = hashNoiseHash(i, j);
        expect(v).toBeGreaterThanOrEqual(-1);
        expect(v).toBeLessThanOrEqual(1);
        values.add(v);
      }
    }
    expect(values.size).toBe(1600);
  });
});

describe('hashNoise2', () => {
  // WHY THIS TEST MATTERS: the open water bends its waves by both values. If
  // the split of the hash or the corner order differs from the shader's, the
  // tests of the waves look at another water than the one drawn.
  it('is the high and the low half of the hash at a lattice point', () => {
    for (const [ix, iy] of [
      [3, 5],
      [-7, 12],
      [900, -4000],
    ] as const) {
      const bits = Math.round(((oracleHash(ix, iy) + 1) * 4294967295) / 2);
      const [high, low] = hashNoise2(ix, iy);
      expect(high).toBeCloseTo(((bits >>> 16) * 2) / 65535 - 1, 9);
      expect(low).toBeCloseTo(((bits & 0xffff) * 2) / 65535 - 1, 9);
    }
    const [a] = hashNoise2(3, 5);
    const [b] = hashNoise2(4, 5);
    expect(hashNoise2(3.5, 5)[0]).toBeCloseTo((a + b) / 2, 12);
  });

  // WHY THIS TEST MATTERS: two values that go together bend all waves alike,
  // and the crests stay parallel.
  it('gives two values that have nothing to do with each other', () => {
    let [both, first, second] = [0, 0, 0];
    for (let i = 0; i < 4000; i += 1) {
      const [p, q] = hashNoise2(i * 1.37, i * 0.71);
      both += p * q;
      first += p * p;
      second += q * q;
    }
    expect(Math.abs(both) / Math.sqrt(first * second)).toBeLessThan(0.06);
  });

  // WHY THIS TEST MATTERS: a constant mistyped in the shader still draws noise.
  it('hashes with the same constants in the shader', () => {
    const glsl = hashNoise2Glsl('bend');
    for (const constant of hashNoiseGlsl('bend').match(/0x[0-9a-f]+u/g) ?? []) {
      expect(glsl).toContain(constant);
    }
    expect(glsl).toContain('vec2 bendNoise2(vec2 x)');
    expect(() => hashNoise2Glsl('gl_x')).toThrow(RangeError);
  });
});

describe('hashNoisePeriodic', () => {
  // WHY THIS TEST MATTERS: at a lattice point the value noise IS the cell's
  // hash; between points it interpolates. A wrong corner order would still
  // look like noise but differ from the shader everywhere.
  it('equals the hash at lattice points and interpolates between them', () => {
    expect(hashNoisePeriodic(3, 5, 64)).toBe(hashNoiseHash(3, 5));
    const a = hashNoiseHash(3, 5);
    const b = hashNoiseHash(4, 5);
    const c = hashNoiseHash(3, 6);
    // Half-way along one axis on a lattice line: the smoothstep weight is
    // 0.5, so the value is the mean of the two corners on that line.
    expect(hashNoisePeriodic(3.5, 5, 64)).toBeCloseTo((a + b) / 2, 12);
    expect(hashNoisePeriodic(3, 5.5, 64)).toBeCloseTo((a + c) / 2, 12);
  });

  // WHY THIS TEST MATTERS: the periodic form lets a caller wrap its
  // coordinates by the period with no seam; that holds only if the noise is
  // equal at x and at x + period, in both axes and across negative cells.
  it('is equal at x and x + period in both axes', () => {
    const period = 64;
    for (const [x, y] of [
      [0.3, 0.7],
      [-12.25, 40.5],
      [63.9, 63.99],
      [-0.01, -63.5],
    ] as const) {
      const v = hashNoisePeriodic(x, y, period);
      expect(hashNoisePeriodic(x + period, y, period)).toBeCloseTo(v, 9);
      expect(hashNoisePeriodic(x, y + period, period)).toBeCloseTo(v, 9);
      expect(hashNoisePeriodic(x - 3 * period, y, period)).toBeCloseTo(v, 9);
    }
  });

  // WHY THIS TEST MATTERS: the GPU form wraps each cell index with GLSL's
  // `mod`, which is never negative. The twin must hash the same wrapped
  // cell, or it differs from the shader at every negative coordinate.
  it('hashes a negative cell as its wrap into [0, period)', () => {
    expect(hashNoisePeriodic(-5, -1, 64)).toBe(hashNoiseHash(59, 63));
    expect(hashNoisePeriodic(64, 130, 64)).toBe(hashNoiseHash(0, 2));
  });

  // A period that is not a positive integer has no lattice to wrap.
  it('refuses a period that is not a positive integer', () => {
    for (const bad of [0, -4, 2.5, Number.NaN, Infinity]) {
      expect(() => hashNoisePeriodic(0, 0, bad)).toThrow(RangeError);
    }
  });
});

describe('octaveFade', () => {
  // WHY THIS TEST MATTERS: the fade is what keeps an octave finer than a
  // pixel from shimmering. It must be whole while the footprint is at most
  // the start ratio of a cell, gone from the end ratio, and never rise.
  it('is 1 up to the start ratio, 0 from the end ratio, monotone between', () => {
    const cell = 4;
    expect(octaveFade(0, cell)).toBe(1);
    expect(octaveFade(0.5 * cell, cell)).toBe(1);
    expect(octaveFade(HASH_NOISE_FADE.endRatio * cell, cell)).toBe(0);
    expect(octaveFade(100 * cell, cell)).toBe(0);
    let last = 1;
    for (let r = 0.5; r <= HASH_NOISE_FADE.endRatio; r += 0.05) {
      const f = octaveFade(r * cell, cell);
      expect(f).toBeLessThanOrEqual(last);
      last = f;
    }
  });

  // The ground's fade is the clouds' swept rule; the two defaults must not
  // drift apart without a test saying so.
  it("defaults to the live clouds' swept ratios", () => {
    expect(HASH_NOISE_FADE.startRatio).toBe(CLOUD_LIVE_NOISE.aaStartRatio);
    expect(HASH_NOISE_FADE.endRatio).toBe(CLOUD_LIVE_NOISE.aaEndRatio);
  });

  // WHY THIS TEST MATTERS: a caller with its own swept rule passes other
  // ratios; a reversed or negative pair would divide by zero or fade the
  // wrong way, so it is refused where it is passed.
  it('takes other ratios and refuses a reversed or negative pair', () => {
    expect(octaveFade(1, 1, 0.5, 2)).toBeGreaterThan(0);
    expect(octaveFade(2, 1, 0.5, 2)).toBe(0);
    expect(() => octaveFade(1, 1, 2, 1)).toThrow(RangeError);
    expect(() => octaveFade(1, 1, -1, 1)).toThrow(RangeError);
    expect(() => octaveFade(1, 0)).toThrow(RangeError);
  });
});

describe('the GLSL chunks', () => {
  // WHY THIS TEST MATTERS: the prefix keeps two users of the noise from
  // defining the same function twice in one program, and the plain chunk's
  // text is the water's (held by water-polish.noise-text.test.ts).
  it('names every function with the prefix', () => {
    const glsl = [
      hashNoiseGlsl('fooBar'),
      hashNoisePeriodicGlsl('fooBar'),
      hashNoiseFadeGlsl('fooBar'),
    ].join('\n');
    expect(glsl).toContain('float fooBarHash(vec2 cell)');
    expect(glsl).toContain('float fooBarNoise(vec2 x)');
    expect(glsl).toContain('float fooBarNoisePeriodic(vec2 x, float period)');
    expect(glsl).toContain(
      'float fooBarOctaveFade(float footprint, float cell)'
    );
    expect(glsl).not.toMatch(/waterPolish/);
  });

  // WHY THIS TEST MATTERS: the GPU fade must use the same ratios as the
  // CPU one, and GLSL needs float literals there (an int is a compile
  // error three.js only logs).
  it('writes the fade ratios into the fade chunk', () => {
    const glsl = hashNoiseFadeGlsl('p');
    expect(glsl).toContain('smoothstep(0.500000000, 4.00000000,');
  });

  // A prefix that is not a GLSL identifier would compile as a syntax error
  // on the phone, far from the call that caused it.
  it('refuses a prefix that is not a GLSL identifier', () => {
    for (const bad of ['', '1x', 'a-b', 'gl_x', 'a b']) {
      expect(() => hashNoiseGlsl(bad)).toThrow(RangeError);
    }
  });
});
