/**
 * Tests for the material of a map's open water.
 *
 * Why this file matters: a patch that misses its place in three's shader draws
 * flat, still water and says nothing; a key that leaves out an option draws
 * another water's program.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { AtmosphereHaze } from './atmosphere-haze.js';
import {
  OpenWaterSurface,
  WATER_SHORE_ATTRIBUTE,
  WATER_SIZE_ATTRIBUTE,
  type OpenWaterOptions,
} from './open-water-surface.js';

const NEAR = { fromM: 900, toM: 1400 };

/** three's real source for the material, patched. */
function compile(
  { material }: OpenWaterSurface,
  { vertexShader, fragmentShader } = THREE.ShaderLib.physical
) {
  const shader = {
    uniforms: {} as Record<string, THREE.IUniform>,
    vertexShader,
    fragmentShader,
  };
  material.onBeforeCompile(
    shader as unknown as THREE.WebGLProgramParametersWithUniforms,
    {} as THREE.WebGLRenderer
  );
  return shader;
}

describe('OpenWaterSurface', () => {
  // WHY: water reflects 2 % looking straight down; three assumes 4 % else.
  it('has the reflection of water', () => {
    const { ior, metalness } = new OpenWaterSurface().material;
    expect(((ior - 1) / (ior + 1)) ** 2).toBeCloseTo(0.02, 3);
    expect(metalness).toBe(0);
  });

  it('reads size and bank from the geometry and shares its clock', () => {
    const water = new OpenWaterSurface({ banks: true });
    const { vertexShader, fragmentShader, uniforms } = compile(water);
    expect(vertexShader).toContain(`attribute float ${WATER_SIZE_ATTRIBUTE};`);
    expect(vertexShader).toContain(`attribute float ${WATER_SHORE_ATTRIBUTE};`);
    expect(fragmentShader).toContain('vWaterShore');
    expect(uniforms['uWaterTime']).toBe(water.uniforms.uWaterTime);
  });

  // WHY: a geometry without the banks' distances reads 0 for them: all of its
  // water would be foam.
  it('asks for no banks unless told so', () => {
    const { vertexShader, fragmentShader } = compile(new OpenWaterSurface());
    expect(vertexShader).not.toContain(WATER_SHORE_ATTRIBUTE);
    expect(fragmentShader).not.toContain('vWaterShore');
  });

  // WHY: a page with painted water below needs the surface only where it is
  // seen from close by; a hard end would draw a circle round the camera, and
  // lighting pixels that are not drawn costs a phone its frame rate.
  it('fades by the distance, ends before the waves, writes no depth', () => {
    const water = new OpenWaterSurface({ near: NEAR });
    const { fragmentShader, uniforms } = compile(water);
    expect(water.material.transparent).toBe(true);
    expect(water.material.depthWrite).toBe(false);
    expect(uniforms['uWaterNear']).toBe(water.uniforms.uWaterNear);
    expect(water.uniforms.uWaterNear.value.toArray()).toEqual([900, 1400]);
    const at = (text: string) => fragmentShader.indexOf(text);
    expect(at('if (waterFade <= 0.0) discard;')).toBeGreaterThan(0);
    expect(at('OpenWater water = openWaterAt(')).toBeGreaterThan(
      at('if (waterFade <= 0.0) discard;')
    );
    expect(at('diffuseColor.a *= waterFade;')).toBeGreaterThan(0);
  });

  it('refuses a range that is none', () => {
    for (const near of [
      { fromM: 5, toM: 5 },
      { fromM: -1, toM: 5 },
      { fromM: 0, toM: Infinity },
    ]) {
      expect(() => new OpenWaterSurface({ near })).toThrow(RangeError);
    }
  });

  // WHY: three shares a program between materials with equal keys.
  it('has a program for each set of options', () => {
    const options: OpenWaterOptions[] = [
      {},
      { banks: true },
      { near: NEAR },
      { banks: true, near: NEAR },
    ];
    const keys = options.map((o) =>
      new OpenWaterSurface(o).material.customProgramCacheKey()
    );
    expect(new Set(keys).size).toBe(options.length);
    expect(new OpenWaterSurface().material.customProgramCacheKey()).toBe(
      keys[0]
    );
  });

  it('takes the atmosphere haze like any lit material', () => {
    const water = new OpenWaterSurface({ banks: true, near: NEAR });
    new AtmosphereHaze({ visibilityKm: 45 }).apply(water.material);
    const { fragmentShader } = compile(water);
    expect(fragmentShader).toContain('openWaterAt');
    expect(fragmentShader).toContain('atmHazeKeep');
  });

  // WHY: a chunk that a three update renames has to stop the compile by name.
  it.each([
    ['vertexShader', 'common'],
    ['vertexShader', 'project_vertex'],
    ['fragmentShader', 'common'],
    ['fragmentShader', 'clipping_planes_fragment'],
    ['fragmentShader', 'color_fragment'],
    ['fragmentShader', 'roughnessmap_fragment'],
    ['fragmentShader', 'normal_fragment_maps'],
  ] as const)('names the chunk it misses: %s, %s', (stage, chunk) => {
    const { vertexShader, fragmentShader } = THREE.ShaderLib.physical;
    const source = {
      ...THREE.ShaderLib.physical,
      vertexShader,
      fragmentShader,
    };
    source[stage] = source[stage].replaceAll(`#include <${chunk}>`, '');
    expect(() => compile(new OpenWaterSurface(), source)).toThrow(
      `has no "#include <${chunk}>" to patch after`
    );
  });

  it('advances its clock, and refuses a step that is none', () => {
    const water = new OpenWaterSurface();
    water.update(0.5);
    water.update(0.25);
    expect(water.uniforms.uWaterTime.value).toBeCloseTo(0.75, 12);
    expect(() => water.update(-1)).toThrow(RangeError);
    expect(() => water.update(Number.NaN)).toThrow(RangeError);
  });
});
