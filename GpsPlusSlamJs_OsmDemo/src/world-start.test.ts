/**
 * `world-start.ts`: the page's first picture.
 *
 * Why these tests matter: the globe fades in over this picture. A horizon at
 * another height or a target beside the middle would jump when it comes, and
 * the way to the ground is a difference of two near numbers that a 32-bit
 * float loses at street level.
 */
import { describe, expect, it, vi } from "vitest";
import {
  Color,
  PerspectiveCamera,
  Vector3,
  type Mesh,
  type Scene,
  type ShaderMaterial,
} from "three";

import {
  createWorldStart,
  START_WAY_GLSL,
  startViewAt,
  WORLD_START,
} from "./world-start.js";

/** The shader's own way to the ground, in 32-bit floats throughout. */
const way = (() => {
  const js = START_WAY_GLSL.replace(
    /float startWay\([^)]*\)/,
    "return function (down, height, radius)",
  )
    .replace(/float (\w+) = ([^;]*);/g, "const $1 = Math.fround($2);")
    .replaceAll("sqrt(", "Math.sqrt(");
  // eslint-disable-next-line @typescript-eslint/no-implied-eval, @typescript-eslint/no-unsafe-call -- the shader's own text
  return new Function(js)() as (
    down: number,
    height: number,
    radius: number,
  ) => number;
})();

describe("the way to the ground", () => {
  it("is right from a street to orbit", () => {
    const r = WORLD_START.earthRadiusM;
    for (const heightM of [2, 300, 10_000, 1e6]) {
      expect(way(1, heightM, r) / heightM).toBeCloseTo(1, 2);
    }
    // Flat ground nearby: the height over the sine of the angle down.
    expect(way(0.5, 300, r)).toBeCloseTo(600, 0);
    // Over the horizon, and beside the Earth from far out.
    expect(way(-0.1, 300, r)).toBe(-1);
    expect(way(0.001, 300, r)).toBe(-1);
    expect(way(0.5, 1e7, r)).toBe(-1);
  });
});

describe("startViewAt", () => {
  it("counts the height over the round Earth, never under the ground", () => {
    expect(startViewAt(new Vector3(0, 500, 0)).heightM).toBeCloseTo(500, 3);
    // A slanted line leaves the round ground behind it.
    const { heightM, up } = startViewAt(new Vector3(100_000, 100_000, 0));
    expect(heightM).toBeGreaterThan(100_700);
    expect(up.x).toBeGreaterThan(0.015);
    expect(startViewAt(new Vector3(50, -20, 0)).heightM).toBe(
      WORLD_START.minHeightM,
    );
  });
});

describe("createWorldStart", () => {
  it("draws on the canvas with the camera's own view, from the link's distance", () => {
    const drawn: ShaderMaterial[] = [];
    const renderer = {
      setRenderTarget: vi.fn(),
      render: vi.fn((scene: Scene) => {
        drawn.push((scene.children[0] as Mesh).material as ShaderMaterial);
      }),
    };
    const start = createWorldStart(renderer);
    const camera = new PerspectiveCamera(60, 2);
    camera.position.set(10, 100, 0);
    start.draw(camera, new Vector3(10, 0, 0), 1000, {
      land: new Vector3(0.1, 0.2, 0.05),
      horizon: new Color(0.5, 0.6, 0.7),
      skyLight: new Color(Math.PI, 0, 0),
    });
    expect(renderer.setRenderTarget).toHaveBeenCalledWith(null);
    const { uniforms } = drawn[0]!;
    expect(uniforms["uHeight"]!.value).toBeCloseTo(1000, 3);
    const half = Math.tan(Math.PI / 6);
    expect((uniforms["uHalf"]!.value as Vector3).x).toBeCloseTo(2 * half, 6);
    expect((uniforms["uHalf"]!.value as Vector3).y).toBeCloseTo(half, 6);
    expect((uniforms["uZenith"]!.value as Color).r).toBeCloseTo(1, 6);
    const freed = vi.fn();
    drawn[0]!.addEventListener("dispose", freed);
    start.dispose();
    expect(freed).toHaveBeenCalledTimes(1);
  });
});
