import * as THREE from "three";
import { describe, expect, it } from "vitest";

import {
  GRASS_ATTRIBUTES,
  GRASS_FIELDS,
  GRASS_PATCH_TRIANGLES,
  grassMaterial,
  grassPatchGeometry,
} from "./grass-blades.js";

const uniforms = {
  grassEye: { value: new THREE.Vector3() },
  grassTime: { value: 0 },
  grassDry: { value: 0 },
  grassReach: { value: 60 },
};

/** The program three would compile, before it expands its chunks. */
const shaderOf = (material: THREE.Material) => {
  const shader = {
    uniforms: {} as Record<string, THREE.IUniform>,
    vertexShader: THREE.ShaderLib.physical.vertexShader,
    fragmentShader: THREE.ShaderLib.physical.fragmentShader,
  };
  material.onBeforeCompile(
    shader as unknown as THREE.WebGLProgramParametersWithUniforms,
    undefined as never,
  );
  return shader;
};

describe("grassPatchGeometry", () => {
  // Why this test matters: the count of triangles is what a phone pays, and
  // the field's budget is worked out from it.
  it("draws two triangles a blade, and every corner of it", () => {
    const geometry = grassPatchGeometry();
    const index = geometry.getIndex()!;
    const corners = geometry.getAttribute("grassBlade");
    expect(index.count / 3).toBe(GRASS_PATCH_TRIANGLES);
    expect(corners.count).toBe(GRASS_PATCH_TRIANGLES * 2);
    expect(new Set(index.array).size).toBe(corners.count);
  });

  // Why this test matters: a pass with a shader of its own (shadows, ambient
  // occlusion) knows no blades; it would draw every patch at the origin.
  it("has nothing to draw for a shader that knows no blades", () => {
    const { array } = grassPatchGeometry().getAttribute("position");
    expect(array.every((v) => v === 0)).toBe(true);
  });

  // Why this test matters: without normals three lights a mesh flat, and that
  // program has no normal for the blades to be lit by: it does not compile.
  it("has normals", () => {
    expect(grassPatchGeometry().getAttribute("normal")).toBeDefined();
  });

  it("asks for as many numbers a patch as it reads", () => {
    const sum = GRASS_ATTRIBUTES.reduce((all, [, size]) => all + size, 0);
    expect(sum).toBe(GRASS_FIELDS);
  });
});

describe("grassMaterial", () => {
  // Why this test matters: a uniform or an attribute the shader reads and
  // nobody gives is 0, and the grass is gone without an error.
  it("declares and is given what its shader reads", () => {
    const shader = shaderOf(grassMaterial(uniforms));
    for (const name of Object.keys(uniforms)) {
      expect(shader.vertexShader).toContain(` ${name};`);
      expect(shader.uniforms[name]).toBe(
        uniforms[name as keyof typeof uniforms],
      );
    }
    for (const [name, size] of GRASS_ATTRIBUTES) {
      expect(shader.vertexShader).toContain(`attribute vec${size} ${name};`);
    }
    expect(shader.fragmentShader).toContain("diffuseColor.rgb *= vGrass;");
  });

  // Why this test matters: the ground's light takes nearly all of the 16
  // texture units a phone has.
  it("takes no texture", () => {
    const { vertexShader, fragmentShader } = shaderOf(grassMaterial(uniforms));
    const plain = THREE.ShaderLib.physical;
    const samplers = (code: string) => code.match(/sampler/g)?.length ?? 0;
    expect(samplers(vertexShader + fragmentShader)).toBe(
      samplers(plain.vertexShader + plain.fragmentShader),
    );
  });
});
