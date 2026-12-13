/**
 * Tests for the painted-ground patch: its hook chaining, its uniforms and
 * settings, and the CPU mirror's fixed points.
 *
 * Why this file matters: the patch goes onto a ground material that already
 * carries a displacement hook and a slope hook. A patch that replaces a hook
 * instead of chaining it flattens the terrain or drops the slope treatment
 * with nothing reported, and a program key that ignores the patch lets
 * three.js reuse the unpatched program.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { glslFloat } from '../utils/glsl-float.js';
import {
  configureGroundPaint,
  createGroundPaintPlane,
  createGroundPaintUniforms,
  GROUND_PAINT,
  groundPaintFactor,
  installGroundPaint,
  PAINT_PERIOD_M,
} from './ground-paint.js';

type Shader = THREE.WebGLProgramParametersWithUniforms;

/** A shader as three.js hands it to `onBeforeCompile`, from its ShaderLib. */
function shaderOf(lib: 'standard' | 'lambert'): Shader {
  const { vertexShader, fragmentShader } = THREE.ShaderLib[lib];
  return { vertexShader, fragmentShader, uniforms: {} } as unknown as Shader;
}

/** Runs the material's compile hook on a fresh shader of its kind. */
function compile(
  material: THREE.Material,
  lib: 'standard' | 'lambert' = 'standard'
): Shader {
  const shader = shaderOf(lib);
  material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
  return shader;
}

describe('installGroundPaint', () => {
  // WHY THIS TEST MATTERS: the ground's displacement and slope hooks run
  // before the paint is installed; both must still run after it.
  it('chains onto the earlier hooks instead of replacing them', () => {
    const material = new THREE.MeshStandardMaterial();
    material.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n// displacement hook'
      );
    };
    const displaced = material.onBeforeCompile.bind(material);
    material.onBeforeCompile = (shader, renderer) => {
      displaced(shader, renderer);
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <common>',
        '#include <common>\n// slope hook'
      );
    };
    const uniforms = createGroundPaintUniforms();
    installGroundPaint(material, uniforms);
    const shader = compile(material);
    expect(shader.vertexShader).toContain('// displacement hook');
    expect(shader.fragmentShader).toContain('// slope hook');
    expect(shader.vertexShader).toContain('vGroundPaintPos =');
    expect(shader.fragmentShader).toContain('groundPaintFactor(');
    // The uniform objects are shared, so a later write reaches the GPU.
    expect(shader.uniforms.uPaint).toBe(uniforms.uPaint);
    expect(shader.uniforms.uPaintOffset).toBe(uniforms.uPaintOffset);
    expect(shader.uniforms.uPaintSunDir).toBe(uniforms.uPaintSunDir);
  });

  // WHY THIS TEST MATTERS: three.js reuses a compiled program by its cache
  // key; if the patch does not change it, a ground that was compiled once
  // without the patch keeps drawing without it.
  it('changes the program cache key and keeps the earlier key in it', () => {
    const material = new THREE.MeshStandardMaterial();
    material.customProgramCacheKey = () => 'earlier';
    installGroundPaint(material, createGroundPaintUniforms());
    expect(material.customProgramCacheKey()).toBe('earlier|ground-paint');
  });

  // WHY THIS TEST MATTERS: three's default key is the TEXT of the material's
  // hook, read when the key is asked for. Once the paint replaces the hook,
  // that text is the paint's own, so a ground with an earlier slope hook and
  // one without would share a key and three.js would reuse one program for
  // both. The earlier hook's text must stay in the key.
  it('keeps an earlier hook in the key when the material has the default key', () => {
    const hooked = new THREE.MeshLambertMaterial();
    hooked.onBeforeCompile = (shader) => {
      shader.fragmentShader += '\n// slope hook';
    };
    const plain = new THREE.MeshLambertMaterial();
    installGroundPaint(hooked, createGroundPaintUniforms());
    installGroundPaint(plain, createGroundPaintUniforms());
    expect(hooked.customProgramCacheKey()).not.toBe(
      plain.customProgramCacheKey()
    );
    expect(hooked.customProgramCacheKey()).toContain('// slope hook');
    expect(hooked.customProgramCacheKey().endsWith('|ground-paint')).toBe(true);
  });

  // WHY THIS TEST MATTERS: the patch anchors on three.js's chunk includes;
  // a three.js update that renames one would leave the patch out silently.
  it("finds every anchor in three.js's lit shader sources", () => {
    for (const lib of ['standard', 'lambert'] as const) {
      const material =
        lib === 'standard'
          ? new THREE.MeshStandardMaterial()
          : new THREE.MeshLambertMaterial();
      installGroundPaint(material, createGroundPaintUniforms());
      expect(() => compile(material, lib)).not.toThrow();
      const { vertexShader, fragmentShader } = THREE.ShaderLib[lib];
      for (const anchor of [
        '#include <common>',
        '#include <defaultnormal_vertex>',
        '#include <project_vertex>',
      ]) {
        expect(vertexShader).toContain(anchor);
      }
      for (const anchor of ['#include <common>', '#include <color_fragment>']) {
        expect(fragmentShader).toContain(anchor);
      }
    }
  });

  // WHY THIS TEST MATTERS: a missing anchor must fail loudly at compile; a
  // patch that skipped it would draw the ground unpainted with no error.
  it('throws at compile when an anchor is missing, instead of drawing unpainted', () => {
    const material = new THREE.MeshStandardMaterial();
    installGroundPaint(material, createGroundPaintUniforms());
    const shader = shaderOf('standard');
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      ''
    );
    expect(() =>
      material.onBeforeCompile(shader, {} as THREE.WebGLRenderer)
    ).toThrow(/color_fragment/);
  });

  // A second install would declare every varying and function twice, a
  // GLSL error found only when the program links on a device.
  it('refuses a second install and a material without lit normals', () => {
    const material = new THREE.MeshStandardMaterial();
    installGroundPaint(material, createGroundPaintUniforms());
    expect(() =>
      installGroundPaint(material, createGroundPaintUniforms())
    ).toThrow(RangeError);
    expect(() =>
      installGroundPaint(
        new THREE.MeshBasicMaterial(),
        createGroundPaintUniforms()
      )
    ).toThrow(RangeError);
  });

  // WHY THIS TEST MATTERS: the period, the fine cells and the octave
  // weights are baked into the GLSL as literals; the CPU mirror reads them
  // from GROUND_PAINT, so a literal that drifts from the constant makes the
  // mirror specify a shader the GPU never draws.
  it('bakes the period, the fine cells and the octave weights into the GLSL', () => {
    const material = new THREE.MeshStandardMaterial();
    installGroundPaint(material, createGroundPaintUniforms());
    const { fragmentShader } = compile(material);
    expect(fragmentShader).toContain(`${glslFloat(PAINT_PERIOD_M)} / cell`);
    const [w0, w1, w2] = GROUND_PAINT.octaveWeights.map((w) => glslFloat(w));
    expect(fragmentShader).toContain(
      `float weights[3] = float[3](${w0}, ${w1}, ${w2});`
    );
    const [c1, c2] = GROUND_PAINT.fineCellsM.map((c) => glslFloat(c));
    expect(fragmentShader).toContain(
      `float cells[3] = float[3](uPaintLargeCell, ${c1}, ${c2});`
    );
    expect(fragmentShader).toContain('groundPaintNoisePeriodic(');
    expect(fragmentShader).toContain('groundPaintOctaveFade(');
    expect(fragmentShader).toContain('uniform float uPaint;');
  });
});

describe('the uniforms and settings', () => {
  // WHY THIS TEST MATTERS: a new patch must not change the ground until it
  // is switched on, and the sun term starts at weight 0.
  it('start off, at the defaults, with the sun straight up', () => {
    const u = createGroundPaintUniforms();
    expect(u.uPaint.value).toBe(0);
    expect(u.uPaintAmplitude.value).toBe(GROUND_PAINT.amplitude);
    expect(u.uPaintOctaves.value).toBe(3);
    expect(u.uPaintLargeCell.value).toBe(128);
    expect(u.uPaintSun.value).toBe(0);
    expect(u.uPaintSunDir.value.toArray()).toEqual([0, 1, 0]);
    expect(u.uPaintOffset.value.toArray()).toEqual([0, 0]);
  });

  // WHY THIS TEST MATTERS: every setting is checked before any is written,
  // so a refused call leaves the ground exactly as it was instead of half
  // configured.
  it('writes valid settings and changes nothing on a bad one', () => {
    const u = createGroundPaintUniforms();
    configureGroundPaint(u, { amplitude: 0.05, octaves: 2, largeCellM: 32 });
    expect(u.uPaintAmplitude.value).toBe(0.05);
    expect(u.uPaintOctaves.value).toBe(2);
    expect(u.uPaintLargeCell.value).toBe(32);
    for (const bad of [
      { amplitude: -0.1 },
      { amplitude: 0.6 },
      { octaves: 0 },
      { octaves: 2.5 },
      { largeCellM: 48 },
      { largeCellM: 16384 },
      { largeCellM: 8192 },
      { largeCellM: 4096 },
      // One ulp above 128: its log2 rounds to 7, but 8192 over it is not a
      // whole number of cells.
      { largeCellM: 128.00000000000003 },
      { sunWeight: 1.5 },
      { sunWeight: Number.NaN },
      { unknown: 1 } as never,
    ]) {
      expect(() => configureGroundPaint(u, { sunWeight: 0.2, ...bad })).toThrow(
        RangeError
      );
      expect(u.uPaintSun.value).toBe(0);
    }
  });

  // WHY THIS TEST MATTERS: at a large cell of the whole period the lattice
  // has one cell, every corner wraps to the same hash, and the largest
  // octave turns into one flat shift of the whole map; at half the period
  // two cells still repeat visibly. A quarter of the period is the largest
  // cell that still mottles.
  it('caps the large cell at a quarter of the period', () => {
    const u = createGroundPaintUniforms();
    configureGroundPaint(u, { largeCellM: PAINT_PERIOD_M / 4 });
    expect(u.uPaintLargeCell.value).toBe(2048);
    for (const largeCellM of [PAINT_PERIOD_M / 2, PAINT_PERIOD_M]) {
      expect(() => configureGroundPaint(u, { largeCellM })).toThrow(
        /largeCellM must be a power of two in \[8, 2048\]/
      );
      expect(() =>
        groundPaintFactor(0, 0, 0, [0, 1, 0], [0, 1, 0], { largeCellM })
      ).toThrow(RangeError);
    }
    expect(u.uPaintLargeCell.value).toBe(2048);
  });
});

describe('groundPaintFactor', () => {
  // WHY THIS TEST MATTERS: the analysis ground compiles the same program
  // with the paint off; off must mean exactly the unpainted colour.
  it('is exactly 1 with the paint off', () => {
    for (const [x, z] of [
      [0, 0],
      [123.4, -567.8],
      [-4000, 9000],
    ] as const) {
      expect(
        groundPaintFactor(x, z, 0, [0.3, 0.9, 0.1], [0.5, 0.5, 0.7], {
          on: false,
          amplitude: 0.5,
          sunWeight: 1,
        })
      ).toBe(1);
    }
  });

  // The mirror describes the painted ground: an omitted `on` means on,
  // unlike the uniforms, which start off. Pinned so neither side flips
  // without the other's callers being updated.
  it('paints when `on` is omitted', () => {
    const at = (state: { on?: boolean }) =>
      groundPaintFactor(0, 0, 0, [0, 1, 0], [0, 1, 0], state);
    expect(at({})).not.toBe(1);
    expect(at({})).toBe(at({ on: true }));
  });

  // WHY THIS TEST MATTERS: the footprint drives the octave fade; a negative
  // or infinite one would silently take every octave whole or drop them all.
  it('refuses a footprint that is negative or not finite', () => {
    expect(() => groundPaintFactor(0, 0, -1, [0, 1, 0], [0, 1, 0])).toThrow(
      RangeError
    );
    expect(() =>
      groundPaintFactor(0, 0, Infinity, [0, 1, 0], [0, 1, 0])
    ).toThrow(RangeError);
  });
});

describe('createGroundPaintPlane', () => {
  const frame = {
    toEnu: (p: { lat: number; lng: number }) => ({
      x: p.lng * 70_000,
      y: p.lat * 111_000,
    }),
  };

  // WHY THIS TEST MATTERS: the offset is the origin's position in the
  // first frame, wrapped by the period, so the shader's coordinates stay
  // small and the pattern stays where it was.
  it('wraps the first-frame position into [0, period)', () => {
    const plane = createGroundPaintPlane(frame);
    const [e, n] = plane.offsetFor({ lat: 1, lng: -1 });
    expect(e).toBeCloseTo(-70_000 + 9 * PAINT_PERIOD_M, 6);
    expect(n).toBeCloseTo(111_000 - 13 * PAINT_PERIOD_M, 6);
  });

  // WHY THIS TEST MATTERS: a NaN offset would reach the shader as a NaN
  // uniform and blank the ground; the plane refuses it where it enters.
  it('refuses an origin or a frame result that is not finite', () => {
    const plane = createGroundPaintPlane(frame);
    expect(() => plane.offsetFor({ lat: Number.NaN, lng: 0 })).toThrow(
      RangeError
    );
    expect(() => plane.offsetFor({ lat: 91, lng: 0 })).toThrow(RangeError);
    const broken = createGroundPaintPlane({
      toEnu: () => ({ x: Infinity, y: 0 }),
    });
    expect(() => broken.offsetFor({ lat: 0, lng: 0 })).toThrow(RangeError);
  });
});
