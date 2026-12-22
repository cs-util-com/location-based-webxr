/**
 * `world-hole.ts`: the hole in the globe's tiles under the demo's ground.
 *
 * Why these tests matter: without the hole the globe's coarse land stands
 * through the city's streets, and a hole that never closes leaves a black
 * square on the Earth. Made of three's clipping planes it cost a page freeze
 * of seconds: `compile` builds a program without them, so every program
 * built ahead was the wrong one and the first draw linked another.
 */
import { describe, expect, it, vi } from "vitest";
import {
  Group,
  type Material,
  Mesh,
  MeshStandardMaterial,
  ShaderLib,
  Vector3,
  type Vector4,
  type WebGLProgramParametersWithUniforms,
  type WebGLRenderer,
} from "three";

import { createWorldHole } from "./world-hole.js";

const compiled = (material: Material) => {
  const shader = {
    uniforms: {} as Record<string, { value: unknown }>,
    vertexShader: ShaderLib.physical.vertexShader,
    fragmentShader: ShaderLib.physical.fragmentShader,
  };
  material.onBeforeCompile(
    shader as unknown as WebGLProgramParametersWithUniforms,
    {} as WebGLRenderer,
  );
  return shader;
};

const tile = (...materials: Material[]) => {
  const scene = new Group();
  for (const m of materials) scene.add(new Mesh(undefined, m));
  return { scene };
};

/** Whether the shader would drop a fragment at this place. */
const drops = (shader: ReturnType<typeof compiled>, x: number, z: number) => {
  const {
    x: west,
    y: north,
    z: east,
    w: south,
  } = shader.uniforms["uWorldHole"]!.value as Vector4;
  return x > west && z > north && x < east && z < south;
};

describe("createWorldHole", () => {
  // WHY: a tile stays loaded while the city's edge moves and closes; a hole
  // that reached only new tiles would leave land over the city or a gap.
  it("drops what lies inside it, from the tiles already there too, and nothing once closed", () => {
    const hole = createWorldHole();
    const material = new MeshStandardMaterial();
    hole.onLoad(tile(material));
    const shader = compiled(material);
    expect(shader.fragmentShader).toMatch(/uWorldHole[^;]*discard;/);
    expect(shader.vertexShader).toContain("vWorldHoleAt = ( modelMatrix");
    expect(drops(shader, 0, 0)).toBe(false);
    hole.open(new Vector3(-10, 0, -20), new Vector3(10, 0, 20));
    expect(drops(shader, 0, 0)).toBe(true);
    expect(drops(shader, 9, -19)).toBe(true);
    expect(drops(shader, 11, 0)).toBe(false);
    expect(drops(shader, 0, 21)).toBe(false);
    hole.close();
    expect(drops(shader, 0, 0)).toBe(false);
  });

  // WHY: the program built ahead has to be the one the first draw uses.
  it("uses no clipping planes", () => {
    const material = new MeshStandardMaterial();
    createWorldHole().onLoad(tile(material));
    expect(material.clippingPlanes).toBeNull();
  });

  // WHY: a tile's own hooks carry its heights and its light, and a program
  // key that stayed the same would share a program that has no hole.
  it("keeps the material's own hook and gives the program a key of its own", () => {
    const material = new MeshStandardMaterial();
    const own = vi.fn();
    material.onBeforeCompile = own;
    material.customProgramCacheKey = () => "land";
    const hole = createWorldHole();
    hole.onLoad(tile(material, material));
    hole.onLoad(tile(material));
    const { fragmentShader } = compiled(material);
    expect(own).toHaveBeenCalledTimes(1);
    expect(fragmentShader.match(/discard;/g)).toHaveLength(1);
    expect(material.customProgramCacheKey()).toBe("land|world-hole");
  });

  // WHY: a three.js upgrade that renames these chunks must fail loudly, not
  // quietly drop the hole and lay the globe's land over the city.
  it("says so when a material has no place for it", () => {
    const material = new MeshStandardMaterial();
    material.onBeforeCompile = (shader) => {
      shader.fragmentShader = "void main() {}";
    };
    createWorldHole().onLoad(tile(material));
    expect(() => compiled(material)).toThrow(/clipping_planes_fragment/);
  });
});
