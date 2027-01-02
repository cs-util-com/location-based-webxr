import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { patchWindowShader, type WindowUniforms } from "./window-shader.js";

const uniforms = (): WindowUniforms => ({
  windowReach: { value: 700 },
  windowLit: { value: new THREE.Vector4() },
});
const standard = () => {
  const { vertexShader, fragmentShader } = THREE.ShaderLib.standard;
  return {
    vertexShader,
    fragmentShader,
    uniforms: {},
  } as unknown as THREE.WebGLProgramParametersWithUniforms;
};

describe("patchWindowShader", () => {
  // Why this test matters: the program is stitched into three's own; a value
  // that is not handed over is a black or missing window, and no unit test
  // elsewhere would see it.
  it("joins the shared uniforms and every attribute of a grid", () => {
    const shader = standard();
    const shared = uniforms();
    patchWindowShader(shader, shared);
    expect(shader.uniforms).toMatchObject(shared);
    for (const name of ["Corner", "Place", "Span", "A", "B", "C"]) {
      expect(shader.vertexShader).toMatch(
        new RegExp(`attribute vec\\d win${name};`),
      );
    }
    for (const name of Object.keys(shared)) {
      expect(shader.fragmentShader).toMatch(
        new RegExp(`uniform (float|vec4) ${name};`),
      );
    }
  });

  // Why this test matters: a constant of the layout that is missing in the
  // module would be written into the program as the word "undefined".
  it("writes only known values into the program", () => {
    const shader = standard();
    patchWindowShader(shader, uniforms());
    expect(shader.vertexShader + shader.fragmentShader).not.toMatch(
      /undefined|NaN|\[object/,
    );
  });

  // Why this test matters: when three.js renames a chunk, the windows must
  // fail aloud and not vanish.
  it("throws for a program without its anchors", () => {
    const shader = standard();
    shader.fragmentShader = "void main() {}";
    expect(() => patchWindowShader(shader, uniforms())).toThrow(/windows/);
  });
});
