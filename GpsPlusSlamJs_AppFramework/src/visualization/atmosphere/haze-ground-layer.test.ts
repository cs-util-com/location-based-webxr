import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { AtmosphereHaze } from './atmosphere-haze.js';
import {
  createHazeGroundLayer,
  hazeGroundLayerDepth,
  HAZE_GROUND_LAYER_GLSL,
} from './haze-ground-layer.js';

const AIR = { densityPerM: 1 / 600, heightM: 80, softM: 300 };

/** The haze's optical depth on level ground, seen from `eyeM` above it. */
const depthAt = (beyondM: number, eyeM: number, distanceM: number) => {
  const wayM = Math.hypot(distanceM, eyeM);
  return hazeGroundLayerDepth(
    { beyondM, wayM, up: -eyeM / wayM, heightM: 0 },
    AIR
  );
};

describe('hazeGroundLayerDepth', () => {
  // WHY THIS TEST MATTERS. The layer begins at the edge of the houses. A depth
  // above 0 inside would veil the city itself, and a step at the edge would
  // draw the very line the haze is there to hide.
  it('is 0 inside the edge and rises from 0 without a step', () => {
    expect(depthAt(0, 2, 900)).toBe(0);
    expect(depthAt(5, 2, 900)).toBeLessThan(0.001);
    // Straight down is the way with the whole layer in it at once.
    expect(depthAt(5, 2000, 1)).toBeLessThan(0.001);
    let before = 0;
    for (let beyondM = 50; beyondM <= 3000; beyondM += 50) {
      const depth = depthAt(beyondM, 300, 2000 + beyondM);
      expect(depth).toBeGreaterThan(before);
      before = depth;
    }
  });

  // WHY: only the part of the way beyond the edge counts, against a sum of
  // small steps. The closed form is what the shader draws.
  it('is the density summed along the way beyond the edge', () => {
    for (const [beyondM, eyeM, distanceM] of [
      [1500, 2, 3000],
      [1500, 300, 3000],
      [4000, 2000, 6000],
    ] as const) {
      const wayM = Math.hypot(distanceM, eyeM);
      const runM = beyondM * (wayM / distanceM);
      const steps = 20_000;
      let sum = 0;
      for (let i = 0; i < steps; i++) {
        const backM = ((i + 0.5) / steps) * runM;
        const heightM = backM * (eyeM / wayM);
        sum += Math.exp(-heightM / AIR.heightM) * AIR.densityPerM;
      }
      expect(depthAt(beyondM, eyeM, distanceM)).toBeCloseTo(
        (sum * runM) / steps,
        3
      );
    }
  });

  // WHY: a hill beyond the edge stands out of a low haze; that is what makes
  // it read as haze and not as a wall.
  it('thins with the height of what is seen, and never goes above the ground value below it', () => {
    const at = (heightM: number) =>
      hazeGroundLayerDepth({ beyondM: 1500, wayM: 3000, up: 0, heightM }, AIR);
    expect(at(240)).toBeCloseTo(at(0) * Math.exp(-3), 6);
    expect(at(-50)).toBe(at(0));
  });
});

describe('hazeGroundLayerDepth with bad input', () => {
  const VIEW = { beyondM: 1500, wayM: 3000, up: 0, heightM: 0 };

  // WHY THIS TEST MATTERS. A depth goes through exp(-depth): one that is no
  // number blacks out what it is used for, a negative one lights it up, and
  // neither says where it came from.
  it('refuses an air or a view that is none', () => {
    expect(hazeGroundLayerDepth(VIEW, AIR)).toBeGreaterThan(0);
    for (const air of [
      { densityPerM: -1 },
      { densityPerM: NaN },
      { heightM: 0 },
      { heightM: -80 },
      { softM: 0 },
      { softM: Infinity },
    ]) {
      expect(
        () => hazeGroundLayerDepth(VIEW, { ...AIR, ...air }),
        JSON.stringify(air)
      ).toThrow(RangeError);
    }
    for (const view of [
      { beyondM: NaN },
      { wayM: -1 },
      { wayM: NaN },
      { up: 1.1 },
      { up: NaN },
      { heightM: NaN },
      { heightM: -Infinity },
    ]) {
      expect(
        () => hazeGroundLayerDepth({ ...VIEW, ...view }, AIR),
        JSON.stringify(view)
      ).toThrow(RangeError);
    }
  });

  it('takes a unit way that rounding made a little longer', () => {
    // WHY: a normalised vector straight up can be a hair over 1.
    const up = 1 + Number.EPSILON;
    expect(hazeGroundLayerDepth({ ...VIEW, up }, AIR)).toBeGreaterThan(0);
  });
});

describe('the haze with a ground layer', () => {
  const compile = (haze: AtmosphereHaze) => {
    const material = new THREE.MeshStandardMaterial();
    haze.apply(material);
    const { vertexShader, fragmentShader, uniforms } = THREE.ShaderLib.standard;
    const shader = {
      vertexShader,
      fragmentShader,
      uniforms: THREE.UniformsUtils.clone(uniforms),
    } as unknown as THREE.WebGLProgramParametersWithUniforms;
    material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
    return { shader, key: material.customProgramCacheKey() };
  };

  // WHY THIS TEST MATTERS. The layer is an option: a page without it must keep
  // the program it had, and one with it must not share that program's key, or
  // three would draw one of the two with the other's shader.
  it('is compiled in only when given, under a key of its own', () => {
    for (const alongView of [false, true]) {
      const plain = compile(
        new AtmosphereHaze({ visibilityKm: 45, alongView })
      );
      const groundLayer = createHazeGroundLayer(new THREE.Texture());
      const layered = compile(
        new AtmosphereHaze({ visibilityKm: 45, alongView, groundLayer })
      );
      expect(plain.shader.fragmentShader).not.toContain('atmLayer');
      expect(layered.shader.fragmentShader).toContain(HAZE_GROUND_LAYER_GLSL);
      // Applied to what is kept of the surface, before the two are mixed.
      expect(layered.shader.fragmentShader).toMatch(
        /atmLayerKept = atmLayerKeep\([\s\S]*atmHazeKeep \*= atmLayerKept;\s*gl_FragColor\.rgb = gl_FragColor\.rgb \* atmHazeKeep/
      );
      expect(layered.shader.uniforms['atmLayerAir']).toBe(
        groundLayer.uniforms.atmLayerAir
      );
      expect(layered.key).not.toBe(plain.key);
    }
  });

  // WHY THIS TEST MATTERS. A look of its own lies on the ground, under the
  // air: mixed in after the air it would keep its brightness from any height,
  // which is what makes a low haze glow at a low sun. And without a look the
  // layer must stay what it was.
  it('draws a look of its own before the air, and has no trace of it without', () => {
    const map = new THREE.Texture();
    const tint = { value: new THREE.Vector3() };
    const glsl = 'uniform vec3 myTint;\nvec3 atmLayerLook() { return myTint; }';
    const compiled = (groundLayer: ReturnType<typeof createHazeGroundLayer>) =>
      compile(new AtmosphereHaze({ visibilityKm: 45, groundLayer }));
    const plain = compiled(createHazeGroundLayer(map));
    const own = compiled(
      createHazeGroundLayer(map, {
        name: 'mine',
        glsl,
        uniforms: { myTint: tint },
      })
    );
    expect(plain.shader.fragmentShader).not.toContain('atmLayerLook');
    expect(own.shader.fragmentShader).toContain(glsl);
    expect(own.shader.fragmentShader).not.toContain('atmLayerKept');
    expect(own.shader.fragmentShader).toMatch(
      /gl_FragColor\.rgb = atmLayerLook\([\s\S]*gl_FragColor\.rgb = gl_FragColor\.rgb \* atmHazeKeep/
    );
    expect(own.shader.uniforms['myTint']).toBe(tint);
    expect(own.key).not.toBe(plain.key);
  });

  // WHY: two scenes drawn into one frame show one map of the edge, each from
  // its own world, and a layer that is off must cost no lookup.
  it('starts off, takes the air it is given and refuses one that is none', () => {
    const layer = createHazeGroundLayer(new THREE.Texture());
    expect(layer.uniforms.atmLayerAir.value.x).toBe(0);
    layer.setAir(AIR);
    expect(layer.uniforms.atmLayerAir.value.toArray()).toEqual([
      1 / 600,
      80,
      300,
    ]);
    expect(() => layer.setAir({ ...AIR, heightM: 0 })).toThrow(RangeError);
    expect(() => layer.setAir({ ...AIR, densityPerM: -1 })).toThrow(RangeError);
    expect(() => layer.setAir({ ...AIR, softM: NaN })).toThrow(RangeError);
    expect(() => layer.setSquare({ x: 0, z: 0 }, 0)).toThrow(RangeError);
  });
});
