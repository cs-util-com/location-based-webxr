/**
 * Why these tests matter: lighting dims the cells' vertex colour, which is the
 * score itself, and a patch of three.js's shader text adds it back. A patch
 * that finds no place in the shader leaves cells that disagree with the legend
 * beside them, with no error anywhere. The hook runs here on the shader text
 * of the installed three.js; the compile itself needs a browser.
 */
import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { cellFaceMaterial } from "./cell-materials.js";
import { CELL_PRESETS } from "./cell-presets.js";

type Shader = THREE.WebGLProgramParametersWithUniforms;

function standardShader(): Shader {
  const { vertexShader, fragmentShader } = THREE.ShaderLib.standard;
  return { uniforms: {}, vertexShader, fragmentShader } as Shader;
}

describe("the cell face's emissive patch", () => {
  // Why this matters: before the emissive chunk the added light would be
  // overwritten, and without the uniform the program does not compile.
  it.each(CELL_PRESETS)(
    "adds the cell's colour after three's emissive chunk ($name)",
    (preset) => {
      const shader = standardShader();
      cellFaceMaterial(preset).onBeforeCompile(
        shader,
        {} as THREE.WebGLRenderer,
      );
      const code = shader.fragmentShader;
      expect(code).toMatch(/#include <common>\s+uniform float uCellEmissive;/);
      expect(code).toMatch(
        /#include <emissivemap_fragment>\s+#ifdef USE_COLOR_ALPHA\s+totalEmissiveRadiance \+= vColor\.rgb \* uCellEmissive;\s+#endif/,
      );
      expect(shader.uniforms["uCellEmissive"]?.value).toBeGreaterThan(0);
    },
  );

  // Why this matters: a three.js update that renames a chunk must stop here,
  // not draw a dimmed score.
  it.each(["#include <common>", "#include <emissivemap_fragment>"])(
    "fails loudly when the fragment shader has no %s",
    (anchor) => {
      const shader = standardShader();
      expect(shader.fragmentShader).toContain(anchor);
      shader.fragmentShader = shader.fragmentShader.replaceAll(anchor, "");
      const material = cellFaceMaterial(CELL_PRESETS[0]!);
      expect(() =>
        material.onBeforeCompile(shader, {} as THREE.WebGLRenderer),
      ).toThrow(`has no "${anchor}" to patch after`);
    },
  );
});
