import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { WATER_NEAR, type CityWater } from "./open-water-view.js";
import {
  cityWaterQuality,
  createReliefWater,
  createReliefWaterCut,
  RELIEF_CUT,
} from "./relief-water.js";

/** A renderer that records where the mask's camera stood at each draw. */
function fakeRenderer() {
  const draws: { x: number; z: number; geometry: THREE.BufferGeometry }[] = [];
  const page = new THREE.WebGLRenderTarget(1, 1);
  let target: THREE.WebGLRenderTarget | null = page;
  const renderer = {
    autoClear: true,
    getRenderTarget: () => target,
    setRenderTarget: (next: THREE.WebGLRenderTarget | null) => {
      target = next;
    },
    getClearColor: (out: THREE.Color) => out.set(0x123456),
    getClearAlpha: () => 1,
    setClearColor: () => undefined,
    clear: () => undefined,
    render: (scene: THREE.Object3D, camera: THREE.Camera) => {
      const { geometry } = scene.children[0] as THREE.Mesh;
      draws.push({ x: camera.position.x, z: camera.position.z, geometry });
    },
  };
  return {
    draws,
    renderer: renderer as unknown as THREE.WebGLRenderer,
    isRestored: () => target === page && renderer.autoClear,
  };
}

/** A tile's shader after the cut's patch, with its uniforms. */
function patchedTile(cut: ReturnType<typeof createReliefWaterCut>) {
  const material = new THREE.MeshStandardMaterial();
  const scene = new THREE.Group().add(
    new THREE.Mesh(new THREE.BufferGeometry(), material),
  );
  cut.patch({ addEventListener: (_, hear) => hear({ scene }) });
  const { vertexShader, fragmentShader } = THREE.ShaderLib.standard;
  const shader = { vertexShader, fragmentShader, uniforms: {} };
  material.onBeforeCompile(shader as never, {} as never);
  const uniforms = shader.uniforms as {
    uWaterCutBox: { value: THREE.Vector3 };
    uWaterCutFrom: { value: THREE.Matrix4 };
  };
  return { ...shader, uniforms, material };
}

/** A square of water round the city's origin. */
const water = (): CityWater => ({
  surface: {
    positions: Float32Array.from([-50, 0, 50, 50, 0, 50, 0, 0, -50]),
    waves: Float32Array.from([1, 1, 1]),
    shoreM: Float32Array.from([0, 0, 0]),
    surf: Float32Array.from([1, 1, 1]),
    flow: new Float32Array(6),
    wake: new Float32Array(3),
    indices: Uint32Array.from([0, 1, 2]),
    blocks: Float32Array.from([0, 0, 0, 80]),
  },
  jets: [],
});

const cameraAt = (x: number, y: number, z: number) => {
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(x, y, z);
  camera.updateMatrixWorld(true);
  return camera;
};

describe("createReliefWaterCut", () => {
  const setup = () => {
    const page = fakeRenderer();
    const cut = createReliefWaterCut({ renderer: page.renderer, maskPx: 4 });
    const root = new THREE.Group();
    return { ...page, cut, root, geometry: new THREE.BufferGeometry() };
  };

  // Why: the mask costs a draw of all the water. Drawn at every frame it
  // would cost what the water itself does; not drawn again it leaves the
  // river uncut where the camera went.
  it("draws its mask again only far from the last one or for other water", () => {
    const { cut, root, geometry, draws, isRestored } = setup();
    cut.open(geometry, root, cameraAt(10, 50, 20));
    cut.open(geometry, root, cameraAt(90, 50, -60));
    expect(draws).toEqual([{ x: 10, z: 20, geometry }]);
    cut.open(geometry, root, cameraAt(10, 50, 140));
    expect(draws.at(-1)).toEqual({ x: 10, z: 140, geometry });
    const next = new THREE.BufferGeometry();
    cut.open(next, root, cameraAt(10, 50, 140));
    expect(draws).toHaveLength(3);
    expect(draws.at(-1)!.geometry).toBe(next);
    // The page's own picture goes on where it was.
    expect(isRestored()).toBe(true);
  });

  // Why: the city stands somewhere on a round Earth. A mask read in the
  // world's axes would cut the ground beside the river.
  it("stands in the city's frame, wherever its root is", () => {
    const { cut, root, geometry, draws } = setup();
    root.matrixAutoUpdate = false;
    root.matrix.makeRotationY(Math.PI / 2).setPosition(1000, 5, -300);
    const inCity = new THREE.Vector3(30, 60, -40);
    const { x, y, z } = inCity.clone().applyMatrix4(root.matrix);
    const { uniforms } = patchedTile(cut);
    cut.open(geometry, root, cameraAt(x, y, z));
    expect(draws[0]!.x).toBeCloseTo(30, 6);
    expect(draws[0]!.z).toBeCloseTo(-40, 6);
    const back = new THREE.Vector3(x, y, z).applyMatrix4(
      uniforms.uWaterCutFrom.value,
    );
    expect(back.distanceTo(inCity)).toBeLessThan(1e-6);
  });

  // Why: closed, the shader must cut nothing, or the ground keeps a hole
  // where a hidden city's river was.
  it("cuts nothing before it is opened and after it is closed", () => {
    const { cut, root, geometry } = setup();
    const { uniforms } = patchedTile(cut);
    expect(uniforms.uWaterCutBox.value.z).toBe(0);
    cut.open(geometry, root, cameraAt(0, 50, 0));
    // All of the cut's reach fits in, from anywhere in one step.
    expect(uniforms.uWaterCutBox.value.z).toBeGreaterThanOrEqual(
      RELIEF_CUT.toM + 100,
    );
    expect(cut.isOpen).toBe(true);
    cut.close();
    expect(uniforms.uWaterCutBox.value.z).toBe(0);
  });

  // Why: farther than the water is whole, a hole in the ground shows.
  it("ends where the water begins to fade", () => {
    expect(RELIEF_CUT.toM).toBeLessThanOrEqual(WATER_NEAR.surface.fromM);
    expect(RELIEF_CUT.fromM).toBeLessThan(RELIEF_CUT.toM);
  });

  // Why: every tile shares one program with the others, and none with a tile
  // of a page that has no cut: a shared key would draw one with the other's.
  it("goes into a tile's shader, under a key of its own", () => {
    const { cut } = setup();
    const { fragmentShader, vertexShader, material } = patchedTile(cut);
    expect(vertexShader).toContain("vWaterCutAt = ");
    expect(fragmentShader).toMatch(/cutWater > 0\.99 [^;]*discard;/);
    expect(material.customProgramCacheKey()).toMatch(/\|water-cut$/);
    expect(patchedTile(cut).material.customProgramCacheKey()).toBe(
      material.customProgramCacheKey(),
    );
  });
});

describe("createReliefWater", () => {
  const setup = (look: "still" | "moving" = "moving") => {
    const root = new THREE.Group();
    const cut = {
      isOpen: false,
      open() {
        cut.isOpen = true;
      },
      close() {
        cut.isOpen = false;
      },
    };
    const hazed: THREE.Object3D[] = [];
    const layer = createReliefWater({
      root,
      cut,
      look,
      haze: (object) => hazed.push(object),
    });
    return { root, cut, layer, hazed };
  };
  const NEAR = cameraAt(0, 60, 100);

  // Why: cut open without whole water over it, the ground shows the coarse
  // globe far below as a hole. Each of these is a way to get there.
  it("opens the ground only under water that is drawn whole", () => {
    const { cut, layer } = setup();
    layer.setShare(1);
    layer.step(NEAR, 0);
    expect(cut.isOpen, "no water yet").toBe(false);
    layer.show(water());
    layer.step(NEAR, 16);
    expect(cut.isOpen, "whole").toBe(true);
    layer.setShare(0.6);
    expect(cut.isOpen, "fading, before the next step").toBe(false);
    layer.step(NEAR, 32);
    expect(cut.isOpen, "fading").toBe(false);
    layer.setShare(1);
    layer.step(cameraAt(0, 5000, 0), 48);
    expect(cut.isOpen, "from far above").toBe(false);
    layer.step(NEAR, 64);
    layer.show(undefined);
    expect(cut.isOpen, "another place").toBe(false);
    layer.show(water());
    layer.step(NEAR, 80);
    layer.dispose();
    expect(cut.isOpen, "gone").toBe(false);
  });

  // Why: the city fades in over a second and a half; whole water in it at
  // once is a flash of dark blue on the bright map.
  it("fades in with the city", () => {
    const { root, layer, hazed } = setup();
    layer.show(water());
    const [surface, spray] = root.children[0]!.children as THREE.Mesh[];
    const opacity = (o: THREE.Mesh) => (o.material as THREE.Material).opacity;
    const whole = opacity(spray!);
    layer.setShare(0.5);
    expect(opacity(surface!)).toBe(0.5);
    expect(opacity(spray!)).toBeCloseTo(whole / 2, 9);
    layer.setShare(1);
    expect(opacity(spray!)).toBe(whole);
    // The page's air is on it from the start: a later hook would recompile.
    expect(hazed).toEqual([root.children[0]]);
  });
});

describe("cityWaterQuality", () => {
  // Why: the tier is the one place that decides what a phone pays.
  it("stands still on the lowest tier and for less motion", () => {
    expect(cityWaterQuality("low", false).look).toBe("still");
    expect(cityWaterQuality("medium", false).look).toBe("moving");
    expect(cityWaterQuality("high", false).look).toBe("moving");
    expect(cityWaterQuality("high", true).look).toBe("still");
    expect(cityWaterQuality("medium", false).maskPx).toBeLessThan(
      cityWaterQuality("high", false).maskPx,
    );
  });
});

describe("the city's own entry", () => {
  // Why: OsmDemo loads it with its page. One value taken from the globe's
  // files would bring the whole Earth, which that page loads much later.
  it("takes nothing but types from outside its folder and the framework", () => {
    const folder = import.meta.dirname;
    const files = readdirSync(folder).filter((f) => /(?<!\.test)\.ts$/.test(f));
    expect(files).toContain("index.ts");
    for (const file of files) {
      const source = readFileSync(join(folder, file), "utf8");
      for (const [, from] of source.matchAll(
        /^(?:import|export) (?!type )[^;]*?from "([^"]+)";/gm,
      )) {
        expect(from, file).toMatch(
          /^(?:\.\/|three$|gps-plus-slam-app-framework\/)/,
        );
      }
    }
  });
});
