import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { DROPS_PER_JET, FountainSpray, sprayDropAt } from './fountain-spray.js';

const NEAR = { fromM: 200, toM: 300 };

function compile(material: THREE.Material) {
  const { vertexShader, fragmentShader } = THREE.ShaderLib.standard;
  const shader = {
    uniforms: {},
    vertexShader,
    fragmentShader,
  } as unknown as THREE.WebGLProgramParametersWithUniforms;
  material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
  return shader;
}

describe('sprayDropAt', () => {
  // Why this test matters: a jet higher than its basin allows, or one that
  // falls through the basin's floor, looks broken at once.
  it('rises to the height, comes back to the foot and lands beside it', () => {
    const heights = Array.from({ length: 101 }, (_, i) =>
      sprayDropAt(3, i / 101, 1, 0)
    );
    expect(Math.max(...heights.map(({ up }) => up))).toBeCloseTo(3, 2);
    expect(Math.min(...heights.map(({ up }) => up))).toBeGreaterThanOrEqual(0);
    expect(Math.max(...heights.map(({ out }) => out))).toBeLessThan(1);
  });

  // Why this test matters: water that floats or drops like a stone is not
  // read as water. A drop 3 m up falls for sqrt(2 * 3 / g) seconds.
  it('takes as long as gravity does', () => {
    const fallS = Math.sqrt((2 * 3) / 9.81);
    expect(sprayDropAt(3, 0, 0, fallS).up).toBeCloseTo(3, 6);
    expect(sprayDropAt(3, 0, 0, 2 * fallS - 1e-9).up).toBeCloseTo(0, 6);
  });
});

describe('FountainSpray', () => {
  const jet = { x: 10, y: 2, z: -5, heightM: 3 };

  // Why this test matters: Munich has over a hundred fountains; one draw each
  // would be a tenth of the city's draws.
  it('is one object for all jets, hidden without any', () => {
    const spray = new FountainSpray(NEAR);
    expect(spray.object.visible).toBe(false);
    spray.setJets([jet, { ...jet, x: 90 }]);
    expect(spray.object.visible).toBe(true);
    const { geometry } = spray.object;
    expect(geometry.getAttribute('position').count).toBe(2 * DROPS_PER_JET);
  });

  // Why this test matters: three culls by the sphere, and one round the feet
  // alone makes a jet vanish while its top is still in view.
  it('has the flight in its bounds', () => {
    const spray = new FountainSpray(NEAR);
    spray.setJets([jet]);
    const sphere = spray.object.geometry.boundingSphere!;
    expect(sphere.containsPoint(new THREE.Vector3(10, 5, -5))).toBe(true);
    expect(sphere.containsPoint(new THREE.Vector3(10, 2, -5))).toBe(true);
  });

  // Why this test matters: the map holds broken numbers, and one NaN in the
  // bounds hides every jet of the city.
  it('refuses a broken jet and keeps the ones it has', () => {
    const spray = new FountainSpray(NEAR);
    spray.setJets([jet]);
    const { geometry } = spray.object;
    expect(() => spray.setJets([{ ...jet, x: NaN }])).toThrow(RangeError);
    expect(() => spray.setJets([{ ...jet, heightM: 0 }])).toThrow(RangeError);
    expect(spray.object.geometry).toBe(geometry);
    expect(() => new FountainSpray({ fromM: 2, toM: 2 })).toThrow(RangeError);
  });

  // Why this test matters: a chunk that three.js renames would leave white
  // squares at every fountain; the patch has to be in the real shader.
  it("patches three's own shader, and the clock reaches it", () => {
    const spray = new FountainSpray(NEAR);
    const { uniforms, vertexShader, fragmentShader } = compile(
      spray.object.material
    );
    expect(vertexShader).toContain('gl_PointSize = max(1.0, sprayPx);');
    expect(fragmentShader).toContain('gl_PointCoord');
    spray.setTime(4.5);
    expect(uniforms['uSprayTime']!.value).toBe(4.5);
  });
});
