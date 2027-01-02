import * as THREE from "three";
import { describe, expect, it } from "vitest";
import {
  buildCityTraffic,
  enuFrameAt,
  NearModelBuilder,
  type CityDetails,
  type OsmFeature,
} from "osm-h3";

import { GRAVES_REACH_M, NearView } from "./near-view.js";

const STILL = { x: 0, y: 0, up: 0 };

/** One triangle at each place, each a block seen from 100 m, off the roads. */
function linesAt(...places: readonly number[]): CityDetails["mesh"] {
  return {
    positions: Float32Array.from(
      places.flatMap((z) => [0, 0, z, 1, 0, z, 0, 0, z - 1]),
    ),
    paint: new Uint8Array(places.length * 12).fill(25),
    indices: Uint32Array.from(
      places.flatMap((_, i) => [0, 1, 2].map((k) => i * 3 + k)),
    ),
    blocks: Float32Array.from(
      places.flatMap((z, i) => [0, 0, z, 1, 100, 0, i * 3, 3]),
    ),
  };
}

/** One stone at each place, each a block. */
function stonesAt(
  ...places: readonly number[]
): NonNullable<CityDetails["graves"]> {
  return {
    places: Float32Array.from(places.flatMap((z) => [0, 0, z, 0])),
    looks: Uint8Array.from(places.flatMap((_, i) => [i, 60, 90, 20, 128, 128])),
    blocks: Float32Array.from(places.flatMap((z, i) => [0, 0, z, 2, i, 1])),
  };
}

const eyeAt = (z: number): THREE.PerspectiveCamera => {
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(0, 2, z);
  camera.updateMatrixWorld(true);
  return camera;
};

const view = (built: CityDetails) => {
  const near = new NearView(new THREE.Group());
  near.show(built, STILL);
  return near;
};
const [lines, stones] = [0, 1].map(
  (i) => (near: NearView) => near.object.children[i] as THREE.Mesh,
) as [(near: NearView) => THREE.Mesh, (near: NearView) => THREE.Mesh];

describe("NearView", () => {
  // Why this test matters: a city has up to 300,000 of these triangles. The
  // page pays for the close ones only when no other one is drawn.
  it("draws the blocks that are close, and others after a walk", () => {
    const near = view({ mesh: linesAt(0, -300, -350) });
    near.follow(eyeAt(0), true);
    expect(near.drawn.triangles).toBe(1);
    const drawn = () => {
      const { index, drawRange } = lines(near).geometry;
      return [...index!.array.slice(0, drawRange.count)];
    };
    expect(drawn()).toEqual([0, 1, 2]);
    near.follow(eyeAt(-320), true);
    expect(drawn()).toEqual([3, 4, 5, 6, 7, 8]);
    near.follow(eyeAt(-900), true);
    expect(near.drawn.triangles).toBe(0);
    expect(lines(near).visible).toBe(false);
  });

  // Why this test matters: with the roads switched off their steps and lane
  // lines hung over the bare ground. Whoever stands still sees it at once.
  it("takes what lies on roads away with them, and brings it back", () => {
    const mesh = linesAt(0, -5);
    mesh.blocks[8 + 5] = 1;
    const built = { mesh };
    const near = view(built);
    const drawnWith = (roads: boolean) => {
      near.show(built, STILL, roads);
      near.follow(eyeAt(0), true);
      return near.drawn.triangles;
    };
    expect([true, false, true].map(drawnWith)).toEqual([2, 1, 2]);
  });

  // Why this test matters: the blocks are chosen again every few metres, not
  // every frame, so what is just out of reach must be there already, or it
  // appears at once in the middle of its fade.
  it("has what comes into reach before the next choice", () => {
    const near = view({ mesh: linesAt(-104) });
    near.follow(eyeAt(0), true);
    expect(near.drawn.triangles).toBe(1);
    const at = lines(near).geometry.index!.version;
    near.follow(eyeAt(-3), true);
    expect(lines(near).geometry.index!.version).toBe(at);
  });

  // Why this test matters: a stone drawn with another one's place or form
  // would jump about the cemetery at every step of the camera.
  it("keeps each stone's place with its form", () => {
    const near = view({
      mesh: linesAt(),
      graves: stonesAt(0, -GRAVES_REACH_M * 2, -GRAVES_REACH_M * 2 - 10),
    });
    near.follow(eyeAt(-GRAVES_REACH_M * 2), true);
    expect(near.drawn).toMatchObject({ triangles: 0, stones: 2 });
    const { attributes } = stones(near).geometry;
    expect(attributes["stonePlace"]!.getZ(0)).toBe(-GRAVES_REACH_M * 2);
    expect(attributes["stoneLook"]!.getX(0)).toBe(1);
    expect(attributes["stoneLook"]!.getX(1)).toBe(2);
    near.follow(eyeAt(GRAVES_REACH_M * 5), true);
    expect(near.drawn.stones).toBe(0);
  });

  // Why this test matters: the city's frame moves with the user; steps left
  // behind would hang in the street beside their stairs.
  it("stands where the shift puts it, and looks from there", () => {
    const near = view({ mesh: linesAt(0) });
    near.show({ mesh: linesAt(0) }, { x: 5, y: 300, up: 2 });
    expect(near.object.position.toArray()).toEqual([5, 2, -300]);
    near.follow(eyeAt(-300), true);
    expect(near.drawn.triangles).toBe(1);
    near.follow(eyeAt(0), true);
    expect(near.drawn.triangles).toBe(0);
  });

  // Why this test matters: no ground, no steps on it; and what an earlier city
  // had must not stay when the next one has none.
  it("draws nothing without ground, and nothing of the city before", () => {
    const near = view({ mesh: linesAt(0), graves: stonesAt(0) });
    near.follow(eyeAt(0), false);
    expect(near.object.visible).toBe(false);
    near.follow(eyeAt(0), true);
    expect(near.drawn).toMatchObject({ triangles: 1, stones: 1 });
    let freed = 0;
    lines(near).geometry.addEventListener("dispose", () => (freed += 1));
    near.show({ mesh: linesAt() }, STILL);
    expect(freed).toBe(1);
    near.follow(eyeAt(0), true);
    expect(near.drawn).toMatchObject({ triangles: 0, stones: 0 });
    near.show(undefined, undefined);
    near.follow(eyeAt(0), true);
    expect(near.object.visible).toBe(false);
  });

  // Why this test matters: the ambient occlusion and the shadow both read the
  // normals. Without any every line and step was drawn black in the page.
  it("gives each vertex the normal of its face", () => {
    const near = view({ mesh: linesAt(0), graves: stonesAt(0) });
    const normal = lines(near).geometry.getAttribute("normal");
    expect(normal.count).toBe(3);
    for (let i = 0; i < 3; i += 1) {
      expect([normal.getX(i), normal.getY(i), normal.getZ(i)]).toEqual([
        0, 1, 0,
      ]);
    }
    const shader = {
      vertexShader: THREE.ShaderLib.standard.vertexShader,
      fragmentShader: THREE.ShaderLib.standard.fragmentShader,
      uniforms: {},
    } as THREE.WebGLProgramParametersWithUniforms;
    const material = stones(near).material as THREE.Material;
    material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
    expect(shader.vertexShader).toContain("objectNormal = vec3(0.0, 1.0, 0.0)");
  });

  // Why this test matters: the sieve must lie below 1 in all 16 pixels, or a
  // near deck has holes. The shader's own formula, read from it.
  it("sieves nothing of what is close", () => {
    const shader = {
      vertexShader: THREE.ShaderLib.standard.vertexShader,
      fragmentShader: THREE.ShaderLib.standard.fragmentShader,
      uniforms: {},
    } as THREE.WebGLProgramParametersWithUniforms;
    const material = lines(view({ mesh: linesAt(0) })).material;
    (material as THREE.Material).onBeforeCompile(
      shader,
      {} as THREE.WebGLRenderer,
    );
    expect(shader.fragmentShader).toContain(
      "vec2 p = floor(mod(gl_FragCoord.xy, 4.0));",
    );
    const steps = Array.from({ length: 16 }, (_, i) => {
      const [x, y] = [i % 4, Math.floor(i / 4)];
      const order = (a: number, b: number) => (2 * a + 3 * b) % 4;
      const fine = order(x % 2, y % 2);
      const coarse = order(Math.floor(x / 2), Math.floor(y / 2));
      return (4 * fine + coarse + 0.5) / 16;
    });
    expect(new Set(steps).size).toBe(16);
    expect(Math.max(...steps)).toBeLessThan(1);
  });

  // Why this test matters: an extra hands over models and gets them drawn. A
  // link missing here and every one of them is built for nobody.
  it("draws the models of a build, from where it stands", () => {
    const all = new NearModelBuilder();
    const post = all.kind("post", {
      reachM: 50,
      most: 9,
      castsShadow: true,
      isOnRoad: true,
    })((b) => b.box({ x: 0, y: 0, h: 0 }, { x: 1, y: 0 }, [1, 1, 1], 0x777777));
    all.put(post, { x: 0, y: 0, h: 0 });
    const built = { mesh: linesAt(), models: all.build()! };
    const near = view(built);
    near.show(built, { x: 0, y: 300, up: 0 });
    expect(near.follow(eyeAt(0), true)).toBe(false);
    expect(near.drawn.models.copies).toBe(0);
    expect(near.follow(eyeAt(-300), true)).toBe(true);
    expect(near.drawn.models).toEqual({ copies: 1, triangles: 10, draws: 1 });
    near.show(built, { x: 0, y: 300, up: 0 }, false);
    near.follow(eyeAt(-300), true);
    expect(near.drawn.models.copies).toBe(0);
    near.show(undefined, undefined);
    near.follow(eyeAt(-300), true);
    expect(near.object.visible).toBe(false);
  });

  // Why this test matters: the cars come in the same build. They stand on the
  // roads, so they go with them, and a person who wants no movement gets none.
  it("drives the cars of a build, on its roads only", () => {
    const street = {
      type: "way",
      id: 1,
      tags: { highway: "primary" },
      geometry: [
        { lat: 50, lng: 7 },
        { lat: 50, lng: 7.01 },
      ],
    } as unknown as OsmFeature;
    const traffic = buildCityTraffic([street], {
      frame: enuFrameAt({ lat: 50, lng: 7.005 }),
      groundHeightM: () => 0,
      box: { minX: -500, minY: -500, maxX: 500, maxY: 500 },
      roadLiftM: 0,
    })!;
    const built = { mesh: linesAt(), traffic };
    const near = view(built);
    const eye = new THREE.PerspectiveCamera(60, 1, 0.1, 3000);
    eye.position.set(-150, 30, 0);
    eye.lookAt(0, 0, 0);
    near.follow(eye, true, 0);
    expect(near.traffic.drawn.moving).toBeGreaterThan(0);
    expect(near.traffic.moves).toBe(true);
    near.follow(eye, true, 40, true);
    expect(near.traffic.moves).toBe(false);
    near.show(built, STILL, false);
    near.follow(eye, true, 80);
    expect(near.traffic.drawn.draws).toBe(0);
    near.show(undefined, undefined);
    near.follow(eye, true, 120);
    expect(near.object.visible).toBe(false);
  });

  // Why this test matters: at noon the roads are brightened. White paint that
  // is not comes out darker than the road it lies on.
  it("wears the brightening of the roads", () => {
    const near = view({ mesh: linesAt(0), graves: stonesAt(0) });
    near.setGain(1.7);
    for (const mesh of [lines(near), stones(near)]) {
      const { color } = mesh.material as THREE.MeshStandardMaterial;
      expect(color.toArray()).toEqual([1.7, 1.7, 1.7]);
    }
  });

  // Why this test matters: a click on a street must reach the street, not the
  // paint on it, and three.js renames shader chunks: a patch that finds none
  // has to fail here and not draw black in the browser.
  it("cannot be clicked, and its shaders find their places", () => {
    const near = view({ mesh: linesAt(0), graves: stonesAt(0) });
    near.follow(eyeAt(0), true);
    const ray = new THREE.Raycaster(
      new THREE.Vector3(0.2, 5, -0.2),
      new THREE.Vector3(0, -1, 0),
    );
    expect(ray.intersectObject(near.object, true)).toEqual([]);
    for (const mesh of [lines(near), stones(near)]) {
      const shader = {
        vertexShader: THREE.ShaderLib.standard.vertexShader,
        fragmentShader: THREE.ShaderLib.standard.fragmentShader,
        uniforms: {},
      } as THREE.WebGLProgramParametersWithUniforms;
      const material = mesh.material as THREE.Material;
      expect(() =>
        material.onBeforeCompile(shader, {} as THREE.WebGLRenderer),
      ).not.toThrow();
    }
  });
});
