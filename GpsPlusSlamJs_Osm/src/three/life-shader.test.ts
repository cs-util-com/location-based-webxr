import * as THREE from "three";
import { describe, expect, it } from "vitest";

import type { LifeKit } from "./life-model.js";
import { lifeMaterial, lifeShadowMaterial } from "./life-shader.js";
import { LifeShadows, LifeSwarm } from "./life-swarm.js";

const uniforms = {
  uLifeNight: { value: 0 },
  uLifeSun: { value: new THREE.Vector3(0, 1, 0) },
};

/** What three.js compiles: its own source after the material's patches. */
function patched(): { vertexShader: string; fragmentShader: string } {
  const shader = {
    vertexShader: THREE.ShaderLib.standard.vertexShader,
    fragmentShader: THREE.ShaderLib.standard.fragmentShader,
    uniforms: {},
  };
  lifeMaterial(uniforms).onBeforeCompile(
    shader as unknown as THREE.WebGLProgramParametersWithUniforms,
    undefined as unknown as THREE.WebGLRenderer,
  );
  return shader;
}

const attributesIn = (source: string): string[] =>
  [...source.matchAll(/attribute \w+ (\w+);/g)].map(([, name]) => name!);

describe("the life shaders", () => {
  // Why this test matters: an attribute the shader reads and the geometry
  // does not have is all zeros, which draws every copy in one point.
  it("read only attributes the swarm has", () => {
    const tri = (kit: LifeKit) =>
      void kit.tri([0, 0, 0], [1, 0, 0], [0, 1, 0], { rgb: 0 });
    const swarm = new LifeSwarm(
      { name: "tri", shapes: [tri], reachM: 1, movesM: 1, most: 1 },
      lifeMaterial(uniforms),
    );
    const names = attributesIn(patched().vertexShader);
    expect(names.length).toBeGreaterThan(10);
    for (const name of names)
      expect(swarm.mesh.geometry.getAttribute(name), name).toBeDefined();

    const shadow = lifeShadowMaterial(uniforms);
    const shadows = new LifeShadows(shadow);
    for (const name of attributesIn(shadow.vertexShader))
      expect(shadows.mesh.geometry.getAttribute(name), name).toBeDefined();
  });

  // Why this test matters: WebGL guarantees 16 vertex attributes and no more;
  // one over it fails to link on exactly those phones that have 16.
  it("keep to the sixteen attributes every device has", () => {
    // Position and normal are three's own; no uv, for there is no texture.
    expect(attributesIn(patched().vertexShader).length + 2).toBeLessThanOrEqual(
      16,
    );
  });
});
