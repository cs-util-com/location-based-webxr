/**
 * Tests for the generated atmosphere GLSL.
 *
 * Why this file matters: CI has no GPU, so nothing here can prove the shaders
 * compute the right sky (the look-dev smoke's parity readback does that). What
 * CAN be held here are the two ways this module fails silently in three.js:
 * a number written as a GLSL int (`6360` in a float expression is a compile
 * error that only logs), and a helper name that collides with three's own
 * `common` chunk once the haze injects this code into three's programs.
 */
import { describe, expect, it } from 'vitest';

import * as THREE from 'three';

import {
  ATMOSPHERE_CLOUD_GLSL,
  ATMOSPHERE_COMMON_GLSL,
  ATMOSPHERE_MAX_SCENE_RADIANCE,
  MULTI_SCATTERING_LUT_FRAGMENT_GLSL,
  SKY_FRAGMENT_GLSL,
  SKY_TRUE_HORIZON_FRAGMENT_GLSL,
  SKY_VIEW_LUT_FRAGMENT_GLSL,
  TRANSMITTANCE_LUT_FRAGMENT_GLSL,
} from './atmosphere-glsl.js';
import { EARTH_ATMOSPHERE, horizonCosZenith } from './atmosphere-model.js';
import { CLOUD_SHEET_FRAGMENT_GLSL } from './cloud-sheet.js';
import { CLOUD_SLAB_FRAGMENT_GLSL } from './cloud-slab.js';
import { glslFloat } from '../../utils/glsl-float.js';

describe('generated shaders', () => {
  const ALL = {
    common: ATMOSPHERE_COMMON_GLSL,
    transmittance: TRANSMITTANCE_LUT_FRAGMENT_GLSL,
    multiScattering: MULTI_SCATTERING_LUT_FRAGMENT_GLSL,
    skyView: SKY_VIEW_LUT_FRAGMENT_GLSL,
    sky: SKY_FRAGMENT_GLSL,
    skyTrueHorizon: SKY_TRUE_HORIZON_FRAGMENT_GLSL,
    // The cloud chunk the dome and the fly-through sheet share, and the sheet.
    clouds: ATMOSPHERE_CLOUD_GLSL,
    cloudSheet: CLOUD_SHEET_FRAGMENT_GLSL,
    // The ray-marched slab.
    cloudSlab: CLOUD_SLAB_FRAGMENT_GLSL,
  };

  // Every function this module defines must be `atm`-prefixed (or be
  // `main`). three's `common` chunk defines `saturate`, `luminance`,
  // `pow2`… and the haze patch puts this code in the same program.
  it.each(Object.entries(ALL))(
    '%s defines only atm-prefixed functions',
    (_name, source) => {
      const defined = [
        ...source.matchAll(
          /^\s*(?:float|vec[234]|void|bool|int)\s+(\w+)\s*\(/gm
        ),
      ].map((m) => m[1]);
      expect(defined.length).toBeGreaterThan(0);
      for (const name of defined) {
        expect(name === 'main' || name!.startsWith('atm')).toBe(true);
      }
    }
  );

  // The constants come from the model, so the GPU cannot drift from the
  // tested numbers. This is a guard on the interpolation, not on the physics.
  it('carries the model constants', () => {
    expect(ATMOSPHERE_COMMON_GLSL).toContain(
      `ATM_GROUND_RADIUS = ${glslFloat(EARTH_ATMOSPHERE.groundRadiusKm)}`
    );
    expect(ATMOSPHERE_COMMON_GLSL).toContain(
      `ATM_MIE_ALBEDO = ${glslFloat(EARTH_ATMOSPHERE.mieAlbedo)}`
    );
  });

  // The transmittance LUT must integrate with the SAME step count as the CPU
  // oracle, or the parity readback compares two different quadratures.
  it('integrates optical depth with the model step count', () => {
    expect(TRANSMITTANCE_LUT_FRAGMENT_GLSL).toContain(
      `ATM_OPTICAL_DEPTH_STEPS = ${EARTH_ATMOSPHERE.opticalDepthSteps};`
    );
  });
});

describe('the cloud chunk explicit-level noise', () => {
  // WHY: a march reads the noise inside a loop, where implicit derivatives
  // are undefined; the explicit-level read must be the same two-octave sum,
  // with the second octave one log2(frequency) coarser, as its coordinates
  // are that much denser.
  it('sums the same two octaves through textureLod', () => {
    const fn = ATMOSPHERE_CLOUD_GLSL.slice(
      ATMOSPHERE_CLOUD_GLSL.indexOf('float atmCloudNoiseLod(')
    );
    expect(fn.startsWith('float atmCloudNoiseLod(')).toBe(true);
    const body = fn.slice(0, fn.indexOf('}'));
    expect(body.split('textureLod(')).toHaveLength(3);
    expect(body).toContain('log2(ATM_CLOUD_OCTAVE2_FREQ)');
    expect(body).toContain('ATM_CLOUD_OCTAVE1_WEIGHT');
    expect(body).not.toContain('texture2D(');
  });
});

describe('the visible sky stays finite in a half-float target', () => {
  // A composer (the look-dev page's desktop bloom tier) renders the sky
  // into a HALF-FLOAT target. The sun disc at golden hour (auto-exposure
  // ×22 × ~15 000× the sky's radiance) overflowed its 65 504 maximum to Inf in
  // red and green, and bloom blurred the Inf across the whole frame: a
  // blue-only picture. The sky's output is clamped below the largest finite
  // half float (from three's own half-float decoder).
  it('clamps its output below the largest finite half float', () => {
    const largestHalf = THREE.DataUtils.fromHalfFloat(0x7bff);
    expect(largestHalf).toBe(65504);
    expect(ATMOSPHERE_MAX_SCENE_RADIANCE).toBeLessThan(largestHalf);
    expect(ATMOSPHERE_MAX_SCENE_RADIANCE).toBeGreaterThan(1000);
    expect(SKY_FRAGMENT_GLSL).toContain(
      'gl_FragColor = vec4(min(radiance * atmRadianceToScene * atmSkyBalance, vec3(ATM_MAX_SCENE_RADIANCE)), 1.0);'
    );
    expect(SKY_FRAGMENT_GLSL).toContain(
      `ATM_MAX_SCENE_RADIANCE = ${glslFloat(ATMOSPHERE_MAX_SCENE_RADIANCE)}`
    );
  });
});

describe('the sun through clouds in the sky', () => {
  const fnBody = (source: string, signature: string) => {
    const start = source.indexOf(signature);
    expect(start).toBeGreaterThan(0);
    let depth = 0;
    for (let i = source.indexOf('{', start); i < source.length; i++) {
      if (source[i] === '{') depth++;
      if (source[i] === '}' && --depth === 0) return source.slice(start, i + 1);
    }
    throw new Error(`unterminated ${signature}`);
  };

  // WHY: the disc is the one term the extinction must reach; a disc added
  // without the factor keeps blazing behind every cloud (the owner's report).
  it('dims the disc by the clouds along the view', () => {
    expect(SKY_FRAGMENT_GLSL).toMatch(
      /atmSampleTransmittance\(atmTransmittanceLut, r, dir\.y\)\s*\*\s*atmCloudDiscTransmittance\(dir\);/
    );
  });

  // WHY: in the slab and sheet modes the visible sky's threshold is 2 (it
  // draws no clouds); the disc must read the REAL threshold, with an
  // explicit level (it runs for disc pixels only: a branch), weighted by how
  // much cloud is drawn there, and be exactly 1 when off.
  it('reads the real threshold, explicitly, and only the drawn cloud', () => {
    const body = fnBody(SKY_FRAGMENT_GLSL, 'float atmCloudDiscTransmittance(');
    expect(body).toContain(
      'if (atmCloudDiscExponent <= 0.0 || atmCloudSunThreshold >= 2.0 || dir.y <= 0.0) return 1.0;'
    );
    expect(body).toContain('atmCloudNoiseLod(');
    expect(body).not.toContain('atmCloudNoise(');
    expect(body).not.toContain('atmCloudThreshold,');
    // The shared weight (cloud-column.ts atmColumnDrawn): the far fade or
    // the horizon fade and the aerial melt, as the cloud shadows use it.
    expect(body).toContain(
      'atmColumnDrawn(s, s * length(dir.xz), dir.y, atmCloudAnchored, atmCloudFarFadeM)'
    );
    expect(body).toContain('exp(-atmCloudDiscExponent * tau * drawn)');
  });

  // WHY: the dome's glow must come from the same column along the view,
  // faded like the cloud it belongs to, and be gated by its strength.
  it('adds the forward glow to the dome, faded like its cloud', () => {
    // Each lobe at its own strength: x the aureole, y the silver lining.
    expect(ATMOSPHERE_CLOUD_GLSL).toContain('uniform vec2 atmCloudForward;');
    expect(ATMOSPHERE_CLOUD_GLSL).toContain(
      'atmForwardPhase(dot(dir, atmSunDirection), atmCloudForward)'
    );
    const body = fnBody(SKY_FRAGMENT_GLSL, 'vec3 atmClouds(');
    expect(body).toContain('if (atmCloudForward.x + atmCloudForward.y > 0.0)');
    expect(body).toContain(
      'atmColumnOpticalDepth(noise, atmCloudThreshold, 0.0, dir.y)'
    );
    expect(body).toContain(
      'atmCloudForwardRadiance(dir, r, tau) * fade * aerial'
    );
  });
});

describe('the cloud chunk’s hex-tiled big shapes', () => {
  // WHY: one switch, `atmCloudHex`, hex-tiles the first octave in every
  // consumer of the shared chunk; the implicit read takes the CONTINUOUS
  // uv's gradients, the march an explicit level.
  it('reads the first octave hex-tiled when atmCloudHex is on', () => {
    expect(ATMOSPHERE_CLOUD_GLSL).toContain('uniform float atmCloudHex;');
    expect(ATMOSPHERE_CLOUD_GLSL).toContain('#ifndef ATM_CLOUD_HEX_GLSL');
    const plain = ATMOSPHERE_CLOUD_GLSL.slice(
      ATMOSPHERE_CLOUD_GLSL.indexOf('float atmCloudNoise(')
    );
    const plainBody = plain.slice(0, plain.indexOf('}'));
    expect(plainBody).toContain('atmCloudHex > 0.5');
    expect(plainBody).toContain(
      'atmCloudHexGrad(atmCloudTexture, uv, dFdx(uv), dFdy(uv), ATM_CLOUD_MEAN)'
    );
    const lod = ATMOSPHERE_CLOUD_GLSL.slice(
      ATMOSPHERE_CLOUD_GLSL.indexOf('float atmCloudNoiseLod(')
    );
    const lodBody = lod.slice(0, lod.indexOf('}'));
    expect(lodBody).toContain(
      'atmCloudHexLod(atmCloudTexture, uv, lod, ATM_CLOUD_MEAN)'
    );
  });
});

describe('the cloud chunk’s repeat', () => {
  // WHY: the two tile reads are the only places the repeat may enter: the
  // dome, the sheet, the slab and the sun disc all go through them, so no
  // reader can be left with clouds of another size. A footprint's level
  // counts the repeated, finer texels, or a march would alias.
  it('scales the coordinate in both reads and the texel of a footprint', () => {
    const body = (name: string) => {
      const from = ATMOSPHERE_CLOUD_GLSL.slice(
        ATMOSPHERE_CLOUD_GLSL.indexOf(name)
      );
      return from.slice(0, from.indexOf('}'));
    };
    expect(ATMOSPHERE_CLOUD_GLSL).toContain('uniform float atmCloudRepeat;');
    for (const name of ['float atmCloudNoise(', 'float atmCloudNoiseLod(']) {
      const text = body(name);
      const at = text.indexOf('uv *= atmCloudRepeat;');
      expect(at).toBeGreaterThan(text.indexOf('atmCloudLive > 0.5'));
      expect(at).toBeLessThan(text.indexOf('atmCloudHex > 0.5'));
    }
    expect(body('float atmCloudNoiseFootprint(')).toContain(
      'log2(footprintKm * atmCloudRepeat / ATM_CLOUD_TEXEL_KM)'
    );
  });
});

describe('the cloud chunk’s live noise', () => {
  // WHY: one switch, `atmCloudLive`, puts every reader of the shared chunk
  // (the dome, the sheet, the slab, the sun disc) on the live per-octave
  // noise, live (a uniform, no new program); the implicit read takes its
  // footprint from the screen derivatives, the explicit-level read from the
  // level, and the slab's march its own footprint (for anti-aliasing). Each
  // branch is an early return before the tile's.
  const body = (name: string) => {
    const fn = ATMOSPHERE_CLOUD_GLSL.slice(ATMOSPHERE_CLOUD_GLSL.indexOf(name));
    return fn.slice(0, fn.indexOf('}'));
  };

  it('declares the switch, the lattice and the basis, and includes the chunk', () => {
    expect(ATMOSPHERE_CLOUD_GLSL).toContain('uniform float atmCloudLive;');
    expect(ATMOSPHERE_CLOUD_GLSL).toContain(
      'uniform sampler2D atmCloudLattice;'
    );
    expect(ATMOSPHERE_CLOUD_GLSL).toContain(
      'uniform vec4 atmCloudLiveBasis[ATM_LIVE_OCTAVES];'
    );
    expect(ATMOSPHERE_CLOUD_GLSL).toContain('#ifndef ATM_CLOUD_LIVE_GLSL');
  });

  it('reads live first in every noise entry point, then the tile as before', () => {
    expect(body('float atmCloudNoise(')).toContain(
      'if (atmCloudLive > 0.5) return atmCloudLiveGrad(atmCloudLattice, atmCloudLiveBasis, atmCloudLiveAmp, uv, atmCloudOffset);'
    );
    expect(body('float atmCloudNoiseLod(')).toContain(
      'if (atmCloudLive > 0.5) return atmCloudLiveAt(atmCloudLattice, atmCloudLiveBasis, atmCloudLiveAmp, uv, atmCloudOffset, lod > 0.0 ? exp2(lod) * ATM_CLOUD_TEXEL_KM : 0.0, float(ATM_LIVE_OCTAVES));'
    );
    const footprint = body('float atmCloudNoiseFootprint(');
    expect(footprint).toContain(
      'if (atmCloudLive > 0.5) return atmCloudLiveAt(atmCloudLattice, atmCloudLiveBasis, atmCloudLiveAmp, uv, atmCloudOffset, footprintKm, atmCloudLiveMarchOctaves);'
    );
    // Off live, the same level the slab took before (twin of cloudSlabLod).
    expect(footprint).toContain(
      'return atmCloudNoiseLod(uv, footprintKm > 0.0 ? max(0.0, log2(footprintKm * atmCloudRepeat / ATM_CLOUD_TEXEL_KM)) : 0.0);'
    );
  });

  it('names the mode the coverage tables are picked by: 0 tile, 1 hex, 2 live', () => {
    expect(body('float atmCloudNoiseMode(')).toContain(
      'return atmCloudLive > 0.5 ? 2.0 : atmCloudHex;'
    );
  });
});

describe('the sky below the true horizon', () => {
  type Dir = { x: number; y: number; z: number };
  const vec = (x: number, y: number, z: number) => ({ x, y, z, xz: { x, z } });

  /** The direction the shader's own text looks up, run as JavaScript. */
  const lookup = (() => {
    const text = SKY_TRUE_HORIZON_FRAGMENT_GLSL;
    const functions =
      text.match(/^(?:float|vec3) atm\w*Horizon(?:Mu|\w*Dir)\([^]*?^\}/gm) ??
      [];
    const from = text.indexOf('vec3 lookup =');
    const js = [
      ...text.match(
        /^const float ATM_(?:GROUND_RADIUS|HORIZON_CLAMP) = .*;$/gm
      )!,
      ...functions.map((f) =>
        f.replace(
          /^\w+ (\w+)\(([^)]*)\)/,
          (_, name: string, args: string) =>
            `function ${name}(${args.replace(/\w+ (?=\w)/g, '')})`
        )
      ),
      text.slice(from, text.indexOf(';', from) + 1),
      'return lookup;',
    ]
      .join('\n')
      .replace(/const float /g, 'const ')
      .replace(/^(\s*)(?:float|vec3) (?=\w+ =)/gm, '$1let ');
    return (dir: Dir, r: number): Dir => {
      const scope = {
        dir: vec(dir.x, dir.y, dir.z),
        r,
        atmClampHorizon: 1,
        vec3: vec,
        length: (v: { x: number; z: number }) => Math.hypot(v.x, v.z),
        normalize: (v: Dir) => {
          const l = Math.hypot(v.x, v.y, v.z);
          return vec(v.x / l, v.y / l, v.z / l);
        },
        max: Math.max,
        sqrt: Math.sqrt,
      };
      // eslint-disable-next-line @typescript-eslint/no-implied-eval, @typescript-eslint/no-unsafe-call -- the shader's own text, its types taken off above
      return new Function(...Object.keys(scope), js)(
        ...Object.values(scope)
      ) as Dir;
    };
  })();

  // Why this test matters: the floor lies below level here. Raising the
  // height of a steep view and normalising after it pushed the lookup back
  // under the horizon, into the half of the table that holds the ground: 20 km
  // up, every view more than 42 degrees down took the ground's colour.
  it('never looks up the ground, however steep the view and high the camera', () => {
    for (const km of [0.001, 1, 8.5, 20, 60, 99]) {
      const r = EARTH_ATMOSPHERE.groundRadiusKm + km;
      const floor = horizonCosZenith(r) + EARTH_ATMOSPHERE.horizonClampDirY;
      for (let deg = -90; deg <= 90; deg += 2.5) {
        for (const azimuth of [0, 1, 4]) {
          const a = (deg * Math.PI) / 180;
          const dir = {
            x: Math.cos(a) * Math.cos(azimuth),
            y: Math.sin(a),
            z: Math.cos(a) * Math.sin(azimuth),
          };
          const at = `${km} km up, ${deg} degrees`;
          const seen = lookup(dir, r);
          expect(seen.y, at).toBeCloseTo(Math.max(dir.y, floor), 9);
          // The same compass direction as the view.
          expect(seen.x * dir.z - seen.z * dir.x, at).toBeCloseTo(0, 9);
          expect(seen.x * dir.x + seen.z * dir.z, at).toBeGreaterThanOrEqual(0);
        }
      }
    }
  });
});
