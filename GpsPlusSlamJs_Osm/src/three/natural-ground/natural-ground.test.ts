import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { GROUND_CLASS_NAMES, type GroundTint } from "../../mesh/ground-tint.js";
import { landBox, landWay, paintLand } from "../../test-utils/land.js";
import { applyGroundTint } from "../ground-tint.js";
import {
  createNaturalGround,
  farGroundTexture,
  groundCellsTexture,
} from "./natural-ground.js";

const sun = { value: new THREE.Vector3(0, 1, 0) };
const WATER = GROUND_CLASS_NAMES.indexOf("water") + 1;
const land = (): GroundTint =>
  paintLand([
    landBox(1, { landuse: "meadow" }, [-90, -90, 90, 90]),
    landBox(2, { natural: "water" }, [-20, -20, 20, 20]),
    landWay(3, { highway: "path" }, [
      [-80, 50],
      [80, 50],
    ]),
  ]);

/** three's own lit shader, as the renderer hands it to the material's hook. */
function compiled(material: THREE.Material) {
  const { vertexShader, fragmentShader } = THREE.ShaderLib.standard;
  const shader = {
    uniforms: {},
    vertexShader,
    fragmentShader,
  } as THREE.WebGLProgramParametersWithUniforms;
  material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
  return shader;
}

describe("the ground's textures", () => {
  // Why this test matters: the far picture marks water by its alpha, as the
  // painted one does; the sea and the haze read it there.
  it("halve the raster for the distance and mark water", () => {
    const tint = land();
    const far = farGroundTexture(tint, tint.palette, 4);
    const { width, height, data } = far.image as {
      width: number;
      height: number;
      data: Uint8Array;
    };
    expect([width, height]).toEqual([
      Math.ceil(tint.width / 2),
      Math.ceil(tint.height / 2),
    ]);
    const alphaAt = (c: number, r: number) => data[(r * width + c) * 4 + 3];
    expect(alphaAt(width >> 1, height >> 1)).toBe(0);
    expect(alphaAt(4, 4)).toBe(255);
  });

  // Why this test matters: a raster of odd sides has a last row of its own,
  // and reading past it gave a black edge.
  it("take a raster of odd sides", () => {
    const one = {
      ...land(),
      width: 3,
      height: 1,
      classes: Uint8Array.from([0, 0, WATER]),
      detail: Uint8Array.from([7, 8, 9]),
    };
    const far = farGroundTexture(one, [0x102030], 1).image.data as Uint8Array;
    expect([...far]).toEqual([16, 32, 48, 255, 16, 32, 48, 0]);
    const cells = groundCellsTexture(one).image.data as Uint8Array;
    expect([...cells]).toEqual([0, 7, 0, 8, WATER, 9]);
  });

  it("refuse a detail of another size", () => {
    const wrong = { ...land(), detail: new Uint8Array(3) };
    expect(() => groundCellsTexture(wrong)).toThrow(RangeError);
  });
});

describe("createNaturalGround", () => {
  // Why this test matters: the same meadow near Cologne is green and in the
  // Sahara sand, by one rule from the place alone.
  it("has the colours of the climate at the origin", () => {
    const ground = createNaturalGround(sun);
    const redOverGreen = (lat: number, lng: number) => {
      ground.setOrigin({ lat, lng });
      const rgb = ground.neutral();
      return (rgb >> 16) / ((rgb >> 8) & 255);
    };
    expect(redOverGreen(50.9, 6.9)).toBeLessThan(1);
    expect(redOverGreen(25, 5)).toBeGreaterThan(1.05);
  });

  it("frees the raster with the tint, and the noise only at its own end", () => {
    const ground = createNaturalGround(sun);
    const freed: string[] = [];
    const watch = (name: string) => {
      const texture = ground.uniforms[name]!.value as THREE.Texture;
      texture.addEventListener("dispose", () => freed.push(name));
    };
    const applied = applyGroundTint(new THREE.MeshStandardMaterial(), land(), {
      natural: ground,
    });
    watch("groundCells");
    watch("groundNoise");
    applied.dispose();
    expect(freed).toEqual(["groundCells"]);
    ground.dispose();
    expect(freed).toEqual(["groundCells", "groundNoise"]);
  });
});

describe("applyGroundTint with a natural ground", () => {
  // Why this test matters: both grounds are drawn by one material in turn; a
  // shared program key would show the first one's shader for both.
  it("is another program than the painted ground", () => {
    const keyOf = (isNatural: boolean) => {
      const material = new THREE.MeshStandardMaterial();
      applyGroundTint(
        material,
        land(),
        isNatural ? { natural: createNaturalGround(sun) } : {},
      );
      return material.customProgramCacheKey();
    };
    expect(keyOf(true)).not.toBe(keyOf(false));
    expect(keyOf(true)).toBe(keyOf(true));
  });

  // Why this test matters: a look that blends by the hour has palettes of its
  // own; natural ground has one, so its looks must not reach the shader.
  it("leaves the looks out, and gives every byte a colour and a kind", () => {
    const material = new THREE.MeshStandardMaterial();
    const tint = land();
    const looked = { ...tint, lookPalettes: [tint.palette, tint.palette] };
    applyGroundTint(material, looked, { natural: createNaturalGround(sun) });
    const shader = compiled(material);
    expect(shader.fragmentShader).toContain("groundNatural(");
    expect(shader.fragmentShader).not.toContain("groundPalette");
    const tones = shader.uniforms["groundTones"]!.value as THREE.Vector4[];
    const declared = /groundTones\[(\d+)\]/.exec(shader.fragmentShader);
    expect(tones).toHaveLength(Number(declared![1]));
    expect(tones[WATER]!.w).toBe(-1);
    expect(tones[0]!.w).toBe(0);
  });
});
