import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { type CityWater } from "./open-water-view.js";
import {
  cityWaterQuality,
  createReliefWater,
  createReliefWaterCut,
  cityWaterRim,
} from "./relief-water.js";

/** One picture of the mask: its middle, half its sides and its channel. */
interface Draw {
  readonly x: number;
  readonly z: number;
  readonly half: readonly number[];
  readonly channel: string;
  readonly geometry: THREE.BufferGeometry;
}

/** A renderer that records each picture drawn into the mask. */
function fakeRenderer() {
  const draws: Draw[] = [];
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
    render: (scene: THREE.Object3D, camera: THREE.OrthographicCamera) => {
      const { geometry, material } = scene.children[0] as THREE.Mesh;
      const { x, z } = camera.position;
      const channel = (
        material as THREE.MeshBasicMaterial
      ).color.getHexString();
      const half = [camera.right, camera.top];
      draws.push({ x, z, half, channel, geometry });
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
    uWaterCutCity: { value: THREE.Vector4 };
    uWaterCutRim: { value: THREE.Vector2 };
    uWaterCutWholeM: { value: number };
  };
  return { ...shader, uniforms, material };
}

/**
 * What the patched shader does to ground under the middle of the water,
 * `awayM` from the camera: how far it goes back in depth, and whether it has
 * a hole. The shader's own lines are run, as their sums are JavaScript too.
 */
function groundAt(tile: ReturnType<typeof patchedTile>, awayM: number) {
  const { vertexShader, fragmentShader, uniforms } = tile;
  if (uniforms.uWaterCutBox.value.z === 0) return { behindM: 0, hole: false };
  const from = vertexShader.indexOf("float cutBehind = ");
  const to = vertexShader.indexOf("if (cutBehind > 0.0)");
  const sums = vertexShader.slice(from, to).replaceAll("float ", "let ");
  const [, near] = /(length\(vViewPosition\) < \w+)\)/.exec(fragmentShader)!;
  const scope = {
    min: Math.min,
    max: Math.max,
    length: () => awayM,
    smoothstep: (a: number, b: number, x: number) =>
      THREE.MathUtils.smoothstep(x, a, b),
    mvPosition: {},
    vViewPosition: {},
    cutInsideM: 1500,
    uWaterCutRim: uniforms.uWaterCutRim.value,
    uWaterCutWholeM: uniforms.uWaterCutWholeM?.value,
  };
  // eslint-disable-next-line @typescript-eslint/no-implied-eval -- the package's own shader
  const run = new Function(
    ...Object.keys(scope),
    `${sums}; return { behindM: cutBehind, hole: ${near} };`,
  );
  return run(...Object.values(scope)) as { behindM: number; hole: boolean };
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
  box: { minX: -2400, minY: -1300, maxX: 1600, maxY: 2400 },
});

/** The box of that water in the axes of the drawing: north is -z. */
const BOX = { minX: -2400, minZ: -2400, maxX: 1600, maxZ: 1300 };

const RIM = { leanM: 200, fadeM: 60 };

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
    const geometry = new THREE.BufferGeometry();
    return {
      ...page,
      cut,
      root,
      geometry,
      drawn: { geometry, box: BOX, rim: RIM },
    };
  };

  // Why: the mask costs a draw of all the water. Drawn at every frame it
  // would cost what the water itself does; not drawn again it leaves the
  // river uncut where the camera went.
  it("draws its mask again only far from the last one or for other water", () => {
    const { cut, root, geometry, drawn, draws, isRestored } = setup();
    cut.open(drawn, root, cameraAt(10, 50, 20));
    cut.open(drawn, root, cameraAt(90, 50, -60));
    expect(draws).toHaveLength(2);
    expect(draws[0]).toMatchObject({ x: 10, z: 20, geometry });
    cut.open(drawn, root, cameraAt(10, 50, 140));
    expect(draws[2]).toMatchObject({ x: 10, z: 140, geometry });
    const next = new THREE.BufferGeometry();
    cut.open(
      { geometry: next, box: BOX, rim: RIM },
      root,
      cameraAt(10, 50, 140),
    );
    expect(draws).toHaveLength(6);
    expect(draws.at(-1)!.geometry).toBe(next);
    // The page's own picture goes on where it was.
    expect(isRestored()).toBe(true);
  });

  // Why: in a flight from high up the camera passes 100 m at nearly every frame,
  // and nobody sees from there how fine the mask round it is.
  it("draws its mask again less often the higher the camera is", () => {
    const { cut, root, drawn, draws } = setup();
    cut.open(drawn, root, cameraAt(0, 3000, 0));
    cut.open(drawn, root, cameraAt(280, 3000, 0));
    expect(draws).toHaveLength(2);
    cut.open(drawn, root, cameraAt(320, 3000, 0));
    expect(draws).toHaveLength(4);
    // Back near the ground the mask lies round the camera again.
    cut.open(drawn, root, cameraAt(150, 200, 0));
    expect(draws).toHaveLength(6);
  });

  // Why: with the mask round the camera alone the ridges of the raw ground stand
  // out of the river as dark blotches where it ends. The city's own picture of
  // the water shares its texture, for the relief has no unit left for another.
  it("holds the water round the camera and all of the city's in one texture", () => {
    const { cut, root, drawn, draws } = setup();
    cut.open(drawn, root, cameraAt(500, 50, -700));
    const [near, city] = draws;
    expect(near).toMatchObject({ x: 500, z: -700, channel: "ff0000" });
    // The map data does not reach as far on every side.
    expect(city).toMatchObject({ x: -400, z: -550, channel: "00ff00" });
    expect(city!.half).toEqual([2000, 1850]);
    // The near one is the finer of the two, or a bank close by is blurred.
    expect(near!.half[0]).toBeLessThan(city!.half[0]! / 2);
    const { fragmentShader, uniforms } = patchedTile(cut);
    expect(uniforms.uWaterCutCity.value.toArray()).toEqual([
      -2400, -2400, 1600, 1300,
    ]);
    expect(fragmentShader).toContain("cutNear ? cutMask.r : cutMask.g");
  });

  // Why: the city stands somewhere on a round Earth. A mask read in the
  // world's axes would cut the ground beside the river.
  it("stands in the city's frame, wherever its root is", () => {
    const { cut, root, drawn, draws } = setup();
    root.matrixAutoUpdate = false;
    root.matrix.makeRotationY(Math.PI / 2).setPosition(1000, 5, -300);
    const inCity = new THREE.Vector3(30, 60, -40);
    const { x, y, z } = inCity.clone().applyMatrix4(root.matrix);
    const { uniforms } = patchedTile(cut);
    cut.open(drawn, root, cameraAt(x, y, z));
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
    const { cut, root, drawn } = setup();
    const { uniforms } = patchedTile(cut);
    expect(uniforms.uWaterCutBox.value.z).toBe(0);
    cut.open(drawn, root, cameraAt(0, 50, 0));
    expect(uniforms.uWaterCutBox.value.z).toBeGreaterThan(0);
    expect(cut.isOpen).toBe(true);
    cut.close();
    expect(uniforms.uWaterCutBox.value.z).toBe(0);
  });

  // Why: under water that fades a hole in the ground shows, and a cut that ends
  // by the camera's distance draws a grainy band across the river from high up.
  it("ends at the city's edge, where the water begins to fade", () => {
    const { cut, root, drawn } = setup();
    const { fragmentShader, uniforms } = patchedTile(cut);
    cut.open(drawn, root, cameraAt(0, 50, 0));
    expect(uniforms.uWaterCutRim.value.toArray()).toEqual([200, 60]);
    expect(fragmentShader).toContain("min(cutIn.x, cutIn.y) > uWaterCutRim.y");
    expect(fragmentShader).not.toContain("cutGrain");
  });

  // Why: where the water fades the ground is whole again, and a river's bed
  // often stands higher than its water: it hid the fade, and the river ended in a
  // straight line. Moved on the screen as well, the ground would tear.
  it("puts the ground behind the water that fades, in depth only", () => {
    const { vertexShader } = patchedTile(setup().cut);
    const patch = vertexShader.slice(vertexShader.indexOf("vWaterCutAt = "));
    expect(patch).toMatch(/float cutBehind = [\d.]+ \* smoothstep\(/);
    expect(patch.match(/gl_Position\S* =/g)).toEqual(["gl_Position.z ="]);
    // Less close to the camera, or a river shows through the bank before it.
    expect(patch).toMatch(/min\(cutBehind, 0\.10* \* cutAwayM\)/);
    // Only while the cut is open.
    expect(patch).toContain("if (uWaterCutBox.z > 0.0) {");
  });

  // Why: the surface also fades by its distance, 20 to 35 km off, sideways too,
  // while the city is drawn by height alone. A hole there shows the coarse globe
  // through half the water; ground that is only closed hides the river at once.
  it("closes the ground behind water that fades with its distance", () => {
    const { fragmentShader } = patchedTile(setup().cut);
    expect(fragmentShader).toMatch(
      /> uWaterCutRim\.y && length\(vViewPosition\) < uWaterCutWholeM\) \{/,
    );
    const { cut, root, drawn } = setup();
    const tile = patchedTile(cut);
    cut.open(drawn, root, cameraAt(0, 50, 0));
    expect(groundAt(tile, 15_000)).toEqual({ behindM: 0, hole: true });
    // All of it behind by the distance at which the hole closes.
    const last = groundAt(tile, 19_999);
    expect(last.hole).toBe(true);
    const first = groundAt(tile, 20_000);
    expect(first.hole).toBe(false);
    expect(first.behindM).toBeGreaterThan(100);
    expect(first.behindM - last.behindM).toBeLessThan(1);
  });

  // Why: every tile shares one program with the others, and none with a tile
  // of a page that has no cut: a shared key would draw one with the other's.
  it("goes into a tile's shader, under a key of its own", () => {
    const { cut } = setup();
    const { fragmentShader, vertexShader, material } = patchedTile(cut);
    expect(vertexShader).toContain("vWaterCutAt = ");
    expect(fragmentShader).toMatch(/cutWater > 0\.99\) discard;/);
    expect(material.customProgramCacheKey()).toMatch(/\|water-cut$/);
    expect(patchedTile(cut).material.customProgramCacheKey()).toBe(
      material.customProgramCacheKey(),
    );
  });
});

describe("cityWaterRim", () => {
  // Why: the map data may end 300 m from the camera, and a wide rim greys the
  // river there; from high up a narrow one is a straight line across a lake.
  it("widens with the camera's height, without a jump", () => {
    for (const h of [-20, 200, 1000]) expect(cityWaterRim(h)).toEqual(RIM);
    expect(cityWaterRim(1750)).toEqual({ leanM: 400, fadeM: 180 });
    for (const h of [2500, 20_000]) {
      expect(cityWaterRim(h)).toEqual({ leanM: 600, fadeM: 300 });
    }
  });
});

/** The street map the water ends on. */
const MAP = { paint: new THREE.Color(0.2, 0.3, 0.4), fromM: 480, toM: 2400 };

describe("createReliefWater", () => {
  const setup = (look: "still" | "moving" = "moving") => {
    const root = new THREE.Group();
    const cut = {
      isLaid: false,
      hasHole: true,
      get isOpen() {
        return cut.isLaid && cut.hasHole;
      },
      rim: RIM,
      open({ rim }: { rim: typeof RIM }) {
        cut.rim = rim;
        cut.isLaid = true;
      },
      setHole(on: boolean) {
        cut.hasHole = on;
      },
      close() {
        cut.isLaid = false;
      },
    };
    const hazed: THREE.Object3D[] = [];
    const layer = createReliefWater({
      root,
      cut,
      look,
      map: MAP,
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
    layer.step(cameraAt(0, 40_000, 0), 48);
    expect(cut.isOpen, "from far above").toBe(false);
    layer.step(NEAR, 64);
    layer.show(undefined);
    expect(cut.isOpen, "another place").toBe(false);
    layer.show(water());
    layer.step(NEAR, 80);
    layer.dispose();
    expect(cut.isOpen, "gone").toBe(false);
  });

  // Why: the city fades out by the camera's height over the sea, from 20 km up,
  // where its water is still nearly opaque. Ground that is only closed there
  // hides the river at once in a plain zoom-out. A town high in the mountains
  // is nearer than 20 km when that begins, and hidden water moves no ground.
  it("keeps the ground behind a city's water until that is gone", () => {
    const { renderer } = fakeRenderer();
    const cut = createReliefWaterCut({ renderer, maskPx: 4 });
    const tile = patchedTile(cut);
    const layer = createReliefWater({
      root: new THREE.Group(),
      cut,
      look: "still",
      map: MAP,
    });
    layer.show(water());
    for (const heightM of [17_000, 20_500, 27_000]) {
      const camera = cameraAt(0, heightM, 0);
      layer.setShare(1);
      layer.step(camera, 0);
      expect(groundAt(tile, heightM).hole).toBe(heightM < 20_000);
      for (const share of [0.9, 0.1]) {
        layer.setShare(share);
        layer.step(camera, 16);
        const { behindM, hole } = groundAt(tile, heightM);
        expect(hole, `${heightM} m, ${share}`).toBe(false);
        expect(behindM, `${heightM} m, ${share}`).toBeGreaterThan(100);
      }
      layer.setShare(0);
      const untouched = { behindM: 0, hole: false };
      expect(groundAt(tile, heightM), "before the next step").toEqual(
        untouched,
      );
      layer.step(camera, 32);
      expect(groundAt(tile, heightM), "hidden").toEqual(untouched);
    }
  });

  // Why: the river is water as far as the city is drawn. Ended by the camera's
  // distance it stopped in the middle of the city from 1,000 m up, and beyond
  // it lay dark ground with the names of the street map.
  it("draws the water from any height the city is seen from, up to its edge", () => {
    const { root, cut, layer } = setup();
    layer.show(water());
    layer.setShare(1);
    layer.step(cameraAt(0, 19_000, 0), 0);
    expect(cut.isOpen).toBe(true);
    const mesh = root.getObjectByName("open-water") as THREE.Mesh;
    const material = mesh.material as THREE.MeshStandardMaterial;
    const { vertexShader, fragmentShader } = THREE.ShaderLib.standard;
    const shader = { vertexShader, fragmentShader, uniforms: {} };
    material.onBeforeCompile(shader as never, {} as never);
    const u = shader.uniforms as Record<
      "uWaterRim" | "uWaterRimBox" | "uWaterRimPaint",
      { value: THREE.Vector2 | THREE.Vector4 | THREE.Color }
    >;
    expect(u.uWaterRim.value.toArray()).toEqual([600, 300]);
    // One rim for both: a cut that goes on under the fade is a hole.
    expect(cut.rim).toEqual({ leanM: 600, fadeM: 300 });
    layer.step(cameraAt(0, 400, 0), 16);
    expect(u.uWaterRim.value.toArray()).toEqual([200, 60]);
    expect(cut.rim).toEqual(RIM);
    const { minX, minZ, maxX, maxZ } = BOX;
    expect(u.uWaterRimBox.value.toArray()).toEqual([minX, minZ, maxX, maxZ]);
    expect(u.uWaterRimPaint.value.toArray()).toEqual([0.2, 0.3, 0.4]);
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
