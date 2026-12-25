/**
 * Why these tests matter: the relief's shader gets this code by text. A piece
 * at the wrong place does not compile, and the relief is gone; a mark on the
 * wrong tile turns a plain into a sea.
 */
import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";

import { isLowTile, patchReliefWater } from "./globe-relief-water.js";
import {
  createGlobeSurfaceUniforms,
  patchGlobeSurfaceShader,
} from "./globe-surface-material.js";
import { litTerrainMaterial } from "./globe-terrain.js";
import { libraryTileMaterial } from "./test-utils/library-tile-material.js";

function standardShader(): THREE.WebGLProgramParametersWithUniforms {
  const { vertexShader, fragmentShader } = THREE.ShaderLib.standard;
  return {
    vertexShader,
    fragmentShader,
    uniforms: {},
  } as THREE.WebGLProgramParametersWithUniforms;
}

const heights = (values: number[]) =>
  new THREE.DataTexture(
    new Float32Array(values),
    values.length,
    1,
    THREE.RedFormat,
    THREE.FloatType,
  );

describe("isLowTile", () => {
  it("marks a tile with land under its sea, and none without heights", () => {
    expect(isLowTile(heights(Array<number>(400).fill(-4)))).toBe(true);
    expect(isLowTile(heights(Array<number>(400).fill(0)))).toBe(false);
    expect(isLowTile(null)).toBe(false);
    expect(isLowTile(new THREE.Texture())).toBe(false);
  });

  // Why: sixteen tiles and more share one grid of 512 x 512 heights.
  it("reads a grid once", () => {
    const texture = heights(Array<number>(400).fill(-4));
    const reads = vi.spyOn(Number, "isNaN");
    isLowTile(texture);
    const first = reads.mock.calls.length;
    expect(first).toBeGreaterThan(0);
    expect(isLowTile(texture.clone())).toBe(true);
    expect(reads.mock.calls.length).toBe(first);
    reads.mockRestore();
  });
});

describe("the relief's water", () => {
  const bounds = { west: 0.1, south: 0.7, east: 0.2, north: 0.8 };
  const compiled = async (surface: boolean) => {
    const template = new THREE.MeshStandardMaterial();
    const uniforms = createGlobeSurfaceUniforms({
      night: new THREE.Texture(),
      clouds: new THREE.Texture(),
    });
    if (surface) {
      template.onBeforeCompile = (shader) => {
        patchGlobeSurfaceShader(shader, uniforms);
      };
    }
    const own = await libraryTileMaterial(vi);
    const lit = litTerrainMaterial(template, own, bounds);
    const shader = standardShader();
    lit.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
    return shader;
  };

  it("is declared before the surface asks for it, after the heights", async () => {
    const shader = await compiled(true);
    const fs = shader.fragmentShader;
    const own = fs.indexOf("float globeReliefWater( float coarse ) {");
    expect(fs).toContain("#define GLOBE_RELIEF_WATER");
    expect(own).toBeGreaterThan(fs.indexOf("uniform sampler2D bumpMap;"));
    expect(own).toBeGreaterThan(fs.indexOf("float groundWater("));
    expect(own).toBeLessThan(fs.indexOf("void main() {"));
    // Only around a city, and gone with the picture as it is.
    const asked = fs.indexOf(
      "globeWater = mix( globeReliefWater( globeWater ), globeWater, uGroundPicture )",
    );
    expect(asked).toBeGreaterThan(fs.indexOf("if ( uGroundOn > 0.0 ) {"));
    expect(shader.uniforms.uTerrainLow?.value).toBe(0);
  });

  it("stays out of a template without the globe's surface", async () => {
    const shader = await compiled(false);
    expect(shader.fragmentShader).not.toContain("globeReliefWater");
    expect(shader.uniforms.uTerrainLow).toBeUndefined();
  });

  // Why: the library writes the line so on a tile that carries the street map;
  // the whole relief failed there.
  it("finds its place in a line the tile library has broken", () => {
    const shader = standardShader();
    patchGlobeSurfaceShader(
      shader,
      createGlobeSurfaceUniforms({
        night: new THREE.Texture(),
        clouds: new THREE.Texture(),
      }),
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      "void main() {",
      "void main(\n\n\t\t\t) {",
    );
    patchReliefWater(shader, false);
    const fs = shader.fragmentShader;
    expect(fs.indexOf("float globeReliefWater(")).toBeGreaterThan(0);
    expect(fs.indexOf("float globeReliefWater(")).toBeLessThan(
      fs.search(/void main\(/),
    );
    expect(fs.match(/void main\(/g)).toHaveLength(1);
  });

  it("fails loudly when it finds no place", () => {
    const shader = standardShader();
    patchGlobeSurfaceShader(
      shader,
      createGlobeSurfaceUniforms({
        night: new THREE.Texture(),
        clouds: new THREE.Texture(),
      }),
    );
    shader.fragmentShader = shader.fragmentShader.replace("void main() {", "");
    expect(() => patchReliefWater(shader, false)).toThrow("void main() {");
  });
});
