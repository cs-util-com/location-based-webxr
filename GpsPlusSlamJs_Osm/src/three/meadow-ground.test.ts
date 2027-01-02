import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { patchMeadowGround } from "./meadow-ground.js";

const standard = () =>
  ({
    uniforms: {},
    vertexShader: THREE.ShaderLib.standard.vertexShader,
    fragmentShader: THREE.ShaderLib.standard.fragmentShader,
  }) as unknown as THREE.WebGLProgramParametersWithUniforms;

describe("patchMeadowGround", () => {
  // WHY THIS TEST MATTERS: the patch changes the paint's colour, so it must come
  // after the colour is there and before the light falls on it.
  it("changes the colour between the paint and the light", () => {
    const shader = standard();
    patchMeadowGround(shader, { value: new THREE.Vector2() });
    const at = (code: string) => shader.fragmentShader.indexOf(code);
    expect(at("float meadowGreen")).toBeGreaterThan(
      at("#include <color_fragment>"),
    );
    expect(at("float meadowGreen")).toBeLessThan(
      at("#include <lights_fragment_begin>"),
    );
    expect(shader.vertexShader).toContain("vMeadowXz = (modelMatrix");
  });

  // WHY THIS TEST MATTERS: with a copy of the offset the patches would jump
  // over the lawn when the scene gets another origin.
  it("keeps the page's own offset", () => {
    const shader = standard();
    const offset = { value: new THREE.Vector2(3, 4) };
    patchMeadowGround(shader, offset);
    expect(shader.uniforms["meadowOffset"]).toBe(offset);
  });

  // WHY THIS TEST MATTERS: a part that three.js renamed would else leave the
  // ground plain with no word.
  it("throws where the shader lacks a part it needs", () => {
    const shader = standard();
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <color_fragment>",
      "",
    );
    expect(() =>
      patchMeadowGround(shader, { value: new THREE.Vector2() }),
    ).toThrow(/meadow ground/);
  });
});
