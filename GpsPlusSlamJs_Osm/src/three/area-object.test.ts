import * as THREE from "three";
import { describe, expect, it } from "vitest";

import type { AreaTiles } from "../mesh/area-tiles.js";
import { areaObject } from "./area-object.js";

/** One triangle on the ground, facing up. */
const TILES: AreaTiles = {
  positions: new Float32Array([0, 5, 0, 0, 5, 4, 4, 5, 0]),
  edges: new Float32Array([0, 0, 3, 3, 0, 0]),
  indices: new Uint32Array([0, 1, 2]),
  triangleCount: 1,
};

/** Runs the material's patch over three's own shader. */
function compiled(
  material: THREE.Material,
  shader = {
    vertexShader: THREE.ShaderLib.basic.vertexShader,
    fragmentShader: THREE.ShaderLib.basic.fragmentShader,
  },
) {
  const parameters = { uniforms: {}, ...shader };
  material.onBeforeCompile(
    parameters as unknown as THREE.WebGLProgramParametersWithUniforms,
    {} as THREE.WebGLRenderer,
  );
  return parameters;
}

describe("areaObject", () => {
  // WHY THIS TEST MATTERS: the lines are drawn from the two distances. When
  // the attribute is missing or named differently every point reads 0, and
  // the whole area is painted as outline.
  it("hands the distances to the shader", () => {
    const { geometry, material } = areaObject(TILES, 0x40a060);
    expect(geometry.getAttribute("areaEdges").array).toBe(TILES.edges);
    expect(geometry.getAttribute("areaEdges").itemSize).toBe(2);
    const { vertexShader, fragmentShader } = compiled(material);
    expect(vertexShader).toContain("attribute vec2 areaEdges;");
    expect(vertexShader).toContain("vAreaEdges = areaEdges;");
    expect(fragmentShader).toContain("vAreaEdges.x");
    expect(fragmentShader).toContain("vAreaEdges.y");
  });

  // WHY THIS TEST MATTERS: a three.js update that renames a chunk would leave
  // an unpatched material, a solid sheet over the ground, with no error.
  it.each([
    ["vertexShader", "#include <common>"],
    ["vertexShader", "#include <project_vertex>"],
    ["fragmentShader", "#include <common>"],
    ["fragmentShader", "#include <color_fragment>"],
  ] as const)("refuses a %s without %s", (stage, anchor) => {
    const { material } = areaObject(TILES, 0x40a060);
    const { vertexShader, fragmentShader } = THREE.ShaderLib.basic;
    const shader = { vertexShader, fragmentShader };
    shader[stage] = shader[stage].replace(anchor, "");
    expect(() => compiled(material, shader)).toThrow(anchor);
  });

  // WHY THIS TEST MATTERS: a link blocks the page. Areas that differ in
  // colour only must share one program, so the colour stays a uniform.
  it("draws every colour with one program", () => {
    const [a, b] = [0x40a060, 0xc03010].map(
      (colour) => areaObject(TILES, colour).material,
    );
    expect(a!.customProgramCacheKey()).toBe(b!.customProgramCacheKey());
    expect(compiled(a!).fragmentShader).toBe(compiled(b!).fragmentShader);
    expect(a!.color.getHex()).toBe(0x40a060);
    // And no other basic material may be handed this program.
    expect(a!.customProgramCacheKey()).not.toBe(
      new THREE.MeshBasicMaterial().customProgramCacheKey(),
    );
  });

  // WHY THIS TEST MATTERS: a see-through surface that writes depth hides the
  // see-through things drawn after it, from some angles only.
  it("is see-through and writes no depth", () => {
    const { material } = areaObject(TILES, 0x40a060);
    expect(material.transparent).toBe(true);
    expect(material.depthWrite).toBe(false);
  });

  // WHY THIS TEST MATTERS: a click finds an area by this very mesh, also
  // between its lines, where nothing is painted.
  it("is hit by a ray from above, between its lines too", () => {
    const object = areaObject(TILES, 0x40a060);
    object.updateMatrixWorld();
    const ray = new THREE.Raycaster(
      new THREE.Vector3(1, 50, 1),
      new THREE.Vector3(0, -1, 0),
    );
    expect(ray.intersectObject(object)).toHaveLength(1);
  });
});
