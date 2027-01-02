import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { createGrassTufts, type GrassGround } from "./grass-tufts.js";

/** A block of 64 x 64 tufts round the origin. */
const meadow = {
  tufts: Uint8Array.from({ length: 4096 * 8 }, (_, i) => {
    const [n, field] = [i >> 3, i % 8];
    return [(n % 64) * 4, (n >> 6) * 4, 0, 0, 1, 128, 7, 1][field]!;
  }),
  blocks: Float32Array.from([-16, 0, 16, 0, 0, 4096]),
};
const STILL = { x: 0, y: 0, up: 0 };
const GROUND: GrassGround = {
  isPainted: true,
  isWanted: true,
  colour: (_, to) => void to.set(0x808080),
};

const grassOn = (isStill: boolean) => {
  const parent = new THREE.Group();
  const grass = createGrassTufts(parent, { isStill });
  const camera = new THREE.PerspectiveCamera();
  camera.position.y = 2;
  const clock = () => {
    const [draw] = parent.children[0]!.children as THREE.Mesh[];
    const shader = {
      uniforms: {} as Record<string, { value: number }>,
      vertexShader: THREE.ShaderLib.standard.vertexShader,
      fragmentShader: THREE.ShaderLib.standard.fragmentShader,
    };
    (draw!.material as THREE.Material).onBeforeCompile(
      shader as unknown as THREE.WebGLProgramParametersWithUniforms,
      {} as THREE.WebGLRenderer,
    );
    return shader.uniforms["tuftTime"]!.value;
  };
  return { parent, grass, camera, clock };
};

describe("createGrassTufts", () => {
  // WHY THIS TEST MATTERS: a view at rest asks for no frame. Grass that is far
  // or hidden must not keep a phone drawing.
  it("asks for frames only while close grass is drawn", () => {
    const { grass, camera } = grassOn(false);
    expect(grass.wantsFrame()).toBe(false);
    grass.show(meadow, STILL);
    grass.follow(camera, 0, GROUND);
    expect(grass.wantsFrame()).toBe(true);
    grass.follow(camera, 20, { ...GROUND, isWanted: false });
    expect(grass.wantsFrame()).toBe(false);
    grass.follow(camera, 40, { ...GROUND, isPainted: false });
    expect(grass.wantsFrame()).toBe(false);
    camera.position.y = 60;
    grass.follow(camera, 60, GROUND);
    expect(grass.wantsFrame()).toBe(false);
  });

  // WHY THIS TEST MATTERS: who asks the system for less motion gets none.
  it("stands still, and asks for nothing, with reduced motion", () => {
    const { grass, camera, clock } = grassOn(true);
    grass.show(meadow, STILL);
    grass.follow(camera, 0, GROUND);
    grass.follow(camera, 90, GROUND);
    expect(clock()).toBe(0);
    expect(grass.wantsFrame()).toBe(false);
  });

  // WHY THIS TEST MATTERS: after a pause the wind goes on where it was. Moved by
  // the whole pause every blade would jump.
  it("moves the wind by the time between frames, a pause by little", () => {
    const { grass, camera, clock } = grassOn(false);
    grass.show(meadow, STILL);
    grass.follow(camera, 1000, GROUND);
    expect(clock()).toBe(0);
    grass.follow(camera, 1050, GROUND);
    expect(clock()).toBeCloseTo(0.05);
    grass.follow(camera, 61_050, GROUND);
    expect(clock()).toBeCloseTo(0.15);
  });

  // WHY THIS TEST MATTERS: the ground has patches of its own, and the last one
  // to write the hook must not throw the others away.
  it("paints the ground on top of what is patched there", () => {
    const { grass, parent } = grassOn(false);
    const material = new THREE.MeshStandardMaterial();
    let calls = 0;
    material.onBeforeCompile = () => void (calls += 1);
    grass.paintGround(material, { value: new THREE.Vector2() });
    const shader = {
      uniforms: {},
      vertexShader: THREE.ShaderLib.standard.vertexShader,
      fragmentShader: THREE.ShaderLib.standard.fragmentShader,
    } as unknown as THREE.WebGLProgramParametersWithUniforms;
    material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
    expect(calls).toBe(1);
    expect(shader.fragmentShader).toContain("meadowGreen");
    grass.dispose();
    expect(parent.children).toHaveLength(0);
  });
});
