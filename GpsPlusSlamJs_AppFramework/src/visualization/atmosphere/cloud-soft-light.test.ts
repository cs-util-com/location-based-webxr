/**
 * The soft light of the marched clouds: light scattered many times inside a
 * cloud, shaded by the clouds toward the sun.
 *
 * Why this file matters: two drawers (the slab here and the globe's
 * spherical shell) light the same clouds with it and are mixed over a band
 * of heights. A constant or a formula that differed between the TypeScript
 * twin and the shader chunk, or a chunk each drawer had to repeat, would
 * show as a step in brightness on every descent.
 */
import { describe, expect, it } from 'vitest';

import { glslFloat } from '../../utils/glsl-float.js';
import { CLOUD_COLUMN } from './cloud-column.js';
import {
  CLOUD_SOFT_LIGHT,
  CLOUD_SOFT_LIGHT_GLSL,
  cloudSoftFill,
  cloudSoftHollow,
  cloudSoftLit,
  cloudSoftScatter,
  cloudSoftSunDepth,
  cloudSoftSunShare,
} from './cloud-soft-light.js';

const L = CLOUD_SOFT_LIGHT;

describe('cloudSoftScatter', () => {
  // WHY: the look is a slow fade. The direct light alone (e^-depth) turned
  // every shaded part dull, which is what this light replaces.
  it('falls with the depth, but keeps a good part where direct light is gone', () => {
    const at = (depth: number) => cloudSoftScatter(depth, 0, 0);
    let last = Infinity;
    for (const depth of [0, 0.5, 1, 2, 5, 10, 20]) {
      expect(at(depth)).toBeLessThan(last);
      last = at(depth);
    }
    expect(at(8)).toBeGreaterThan(0.4 * at(0));
    expect(Math.exp(-8)).toBeLessThan(0.001);
  });

  // WHY: a share of a white surface's light. Above 1 away from the sun a
  // cloud would glow by itself.
  it('is never brighter than a white surface away from the sun', () => {
    for (const cos of [-1, -0.5, 0]) {
      expect(cloudSoftScatter(0, cos, 0)).toBeLessThan(1);
    }
  });

  // WHY: thin cloud toward the sun is the bright one; the lobe is capped, or
  // the pixels at the sun would clip to white.
  it('is brighter toward the sun, up to its cap', () => {
    expect(cloudSoftScatter(0, 1, 0)).toBeGreaterThan(
      cloudSoftScatter(0, -1, 0)
    );
    expect(cloudSoftScatter(0, 1, 0)).toBeCloseTo(
      L.lobe * L.lobeCap + L.even,
      12
    );
  });

  it('is darker in a hollow, by the constant share', () => {
    expect(
      cloudSoftScatter(2, 0.3, 1) / cloudSoftScatter(2, 0.3, 0)
    ).toBeCloseTo(1 - L.hollow, 12);
  });

  it('refuses a depth, a cosine or a hollow out of range', () => {
    expect(() => cloudSoftScatter(-1, 0, 0)).toThrow(RangeError);
    expect(() => cloudSoftScatter(Number.NaN, 0, 0)).toThrow(RangeError);
    expect(() => cloudSoftScatter(1, 1.1, 0)).toThrow(RangeError);
    expect(() => cloudSoftScatter(1, 0, 2)).toThrow(RangeError);
  });
});

describe('cloudSoftSunDepth', () => {
  const deck = CLOUD_COLUMN.topM - CLOUD_COLUMN.baseM;
  const whole = () => ({ rawM: deck, sunHeightM: 0 });

  // WHY: this is the read the column's own light cannot make: a neighbour
  // that stands toward the sun and higher than the sun's ray there.
  it('counts a neighbour higher than the ray toward the sun, not a lower one', () => {
    const at = (rawM: number) =>
      cloudSoftSunDepth(
        (alongM) => ({ rawM, sunHeightM: 100 + 0.2 * alongM }),
        {
          heightM: 100,
          sunY: 0.2,
        }
      );
    expect(at(0)).toBe(0);
    expect(at(50)).toBe(0);
    expect(at(400)).toBeGreaterThan(1);
  });

  // WHY (cost): the reads are the price of this light, so their number is a
  // constant of the look and never grows with the way to the sun.
  it('reads the same few columns at any sun, within its longest reach', () => {
    for (const sunY of [-0.2, 0, 0.02, 0.3, 1]) {
      const read: number[] = [];
      cloudSoftSunDepth(
        (alongM) => {
          read.push(alongM);
          return whole();
        },
        { heightM: 0, sunY }
      );
      expect(read).toHaveLength(L.sunReads);
      expect(Math.max(...read)).toBeLessThanOrEqual(L.maxReachKm * 1000);
      expect([...read].sort((a, b) => a - b)).toEqual(read);
    }
  });

  // WHY: a deck drawn twice as thick far up has half the density, so the same
  // cloud must shade alike (else the light would change with the height).
  it('keeps the depth when the deck is scaled with its density', () => {
    const at = (thickness: number) =>
      cloudSoftSunDepth(
        (alongM) => ({
          rawM: 300 * thickness,
          sunHeightM: alongM * 0.5,
        }),
        { heightM: 0, sunY: 0.5, thickness }
      );
    expect(at(2)).toBeCloseTo(at(1), 6);
  });
});

describe('cloudSoftHollow', () => {
  it('is 0 on a crown, 1 deep under the cloud around it, and between in 0..1', () => {
    expect(cloudSoftHollow(400, 100)).toBe(0);
    expect(cloudSoftHollow(100, 400)).toBe(1);
    expect(cloudSoftHollow(200, 200)).toBeCloseTo(L.hollowRest, 12);
  });
});

describe('cloudSoftSunShare', () => {
  // WHY: the light does not fall with the sun's height as a flat top's does
  // (that is the dull low sun), so it needs its own end at the horizon.
  it('is whole for a low sun and gone below the horizon', () => {
    expect(cloudSoftSunShare(0.1)).toBe(1);
    expect(cloudSoftSunShare(-0.05)).toBe(0);
    expect(cloudSoftSunShare(0.02)).toBeGreaterThan(0);
    expect(cloudSoftSunShare(0.02)).toBeLessThan(1);
  });
});

describe('cloudSoftLit', () => {
  const lit = (over: Partial<Parameters<typeof cloudSoftLit>[0]> = {}) =>
    cloudSoftLit({
      sun: [3, 2, 1],
      sky: [0.1, 0.2, 0.4],
      side: 0,
      column: 5,
      sunY: 0.5,
      cosToSun: 0,
      hollow: 0,
      ...over,
    });

  // WHY: seen from the ground a thick cloud has a dark foot and from above a
  // bright top; with the two alike the clouds are paper.
  it('lights the top more than the foot of a thick column, and both alike without one', () => {
    const { over, under } = lit();
    for (const c of [0, 1, 2] as const)
      expect(over[c]).toBeGreaterThan(under[c]);
    const thin = lit({ column: 0, sky: [0, 0, 0] });
    expect(thin.under).toEqual(thin.over);
  });

  it('takes the sun colour, and the sky alone at night', () => {
    const night = lit({ sun: [0, 0, 0] });
    expect(night.over).toEqual([0.1, 0.2, 0.4]);
    expect(night.under[2]).toBeCloseTo(0.4 * L.skyUnder, 12);
    const day = lit({ sky: [0, 0, 0] });
    expect(day.over[0] / day.over[2]).toBeCloseTo(3, 12);
  });
});

describe('CLOUD_SOFT_LIGHT_GLSL', () => {
  // WHY: both drawers include this text; a number typed into it would part
  // from the twin the tests above hold.
  it('takes every constant from the TypeScript', () => {
    for (const v of [
      L.maxReachKm,
      L.directRate,
      L.slowRate,
      L.even,
      L.lobe,
      L.lobeG,
      L.lobeCap,
      L.hollow,
      L.hollowRest,
      L.hollowM,
      L.hollowFootprintKm,
      L.skyUnder,
      L.skyHollow,
      L.ownMuFloor,
      CLOUD_COLUMN.extinctionPerM,
      CLOUD_COLUMN.baseSoftM,
    ]) {
      expect(CLOUD_SOFT_LIGHT_GLSL).toContain(glslFloat(v));
    }
    expect(CLOUD_SOFT_LIGHT_GLSL).toContain(`i < ${L.sunReads}`);
  });

  // WHY: the tests above run the TypeScript; the shader's own lines are pinned,
  // or a term lost there would pass every one of them.
  it('computes what the twins compute', () => {
    const f = glslFloat;
    for (const line of [
      `float even = ${f(L.even)} / (1.0 + ${f(L.slowRate)} * depth);`,
      'float to = reach * share * share;',
      `clamp((min(raw, deckM) - height) / (${f(CLOUD_COLUMN.baseSoftM)} * thickness), 0.0, 1.0);`,
      `depth += ${f(CLOUD_COLUMN.extinctionPerM)} / thickness * inside * (to - from) * 1000.0;`,
      `float own = column / max(sunY, ${f(L.ownMuFloor)});`,
      'over = sun * atmSoftScatter(side, cosToSun, hollow) / 3.141592653589793 + softSky;',
      `under = sun * atmSoftScatter(side + own, cosToSun, hollow) / 3.141592653589793 + ${f(L.skyUnder)} * softSky;`,
    ]) {
      expect(CLOUD_SOFT_LIGHT_GLSL).toContain(line);
    }
  });

  // WHY: the fill is a least brightness, not more light: a sky that already
  // gives it must stay as it is, and the clouds' shaded side a soft blue.
  it('fills the sky up to a least luminance, in a soft blue', () => {
    const lum = (c: readonly number[]) =>
      0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
    expect(cloudSoftFill([1, 2, 3], 0)).toEqual([1, 2, 3]);
    expect(cloudSoftFill([10, 20, 30], 15)).toEqual([10, 20, 30]);
    const filled = cloudSoftFill([1, 1, 2], 28);
    expect(lum(filled)).toBeCloseTo(28, 1);
    expect(filled[2]).toBeGreaterThan(filled[0]);
    expect(() => cloudSoftFill([1, 1, 1], -1)).toThrow(RangeError);
    expect(CLOUD_SOFT_LIGHT_GLSL).toContain(
      'sky + max(0.0, least - dot(sky, vec3(0.2126, 0.7152, 0.0722)))'
    );
  });

  // WHY: a drawer brings its own column (flat or on a sphere); without the
  // declaration ahead of it the chunk would only compile in one of the two.
  it('declares the column its drawer defines', () => {
    expect(CLOUD_SOFT_LIGHT_GLSL).toContain(
      'void atmSoftColumn(vec3 p, vec3 dir, float alongKm, float footprintKm, float threshold, out float raw, out float height);'
    );
  });
});
