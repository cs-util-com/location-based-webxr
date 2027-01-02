import * as THREE from "three";
import { describe, expect, it } from "vitest";

import {
  BLOCK_VALUES,
  RUN_LOOKS,
  RUN_PLACES,
  type CityWindows,
} from "../mesh/window-runs.js";
import {
  repackWindowsForCamera,
  setWindowsSunHeight,
  WINDOW_MAX_GRIDS,
  WINDOW_REACH_M,
  windowObjects,
} from "./window-layer.js";

/** One block of `each` equal grids at every x; a grid's seed is its number. */
function windowsAt(xs: readonly number[], each = 1): CityWindows {
  const count = xs.length * each;
  const places = new Int16Array(count * RUN_PLACES);
  const looks = new Uint8Array(count * RUN_LOOKS);
  const blocks = new Float32Array(xs.length * BLOCK_VALUES);
  for (let i = 0; i < count; i++) {
    places.set([100, 200, 300, 400, 0, 250], i * RUN_PLACES);
    looks[i * RUN_LOOKS] = Math.floor(i / each) + 1;
  }
  xs.forEach((x, i) =>
    blocks.set([x, 0, 0, x, 0, 0, 5, i * each, each], i * BLOCK_VALUES),
  );
  return { places, looks, blocks };
}

const cameraAt = (x: number): THREE.PerspectiveCamera => {
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(x, 0, 0);
  camera.updateMatrixWorld();
  return camera;
};
const geometryOf = (mesh: THREE.Mesh) =>
  mesh.geometry as THREE.InstancedBufferGeometry;
/** The block numbers of what is drawn, in order. */
const drawn = (mesh: THREE.Mesh): number[] => {
  const cols = geometryOf(mesh).getAttribute("winA");
  return Array.from({ length: geometryOf(mesh).instanceCount }, (_, i) =>
    cols.getX(i),
  );
};

describe("windowObjects", () => {
  it("draws nothing for a city without windows", () => {
    expect(windowObjects(undefined)).toEqual([]);
    expect(windowObjects(windowsAt([]))).toEqual([]);
  });

  // Why this test matters: two triangles per grid up to the limit, and one
  // draw, are what the layer may cost; a click must go through to the wall.
  it("is one mesh that is never hit and never grows past its limit", () => {
    const [mesh, ...more] = windowObjects(windowsAt([0], WINDOW_MAX_GRIDS + 9));
    expect(more).toEqual([]);
    repackWindowsForCamera(mesh!, cameraAt(0));
    expect(geometryOf(mesh!).instanceCount).toBe(WINDOW_MAX_GRIDS);
    expect(geometryOf(mesh!).index!.count).toBe(6);
    const ray = new THREE.Raycaster(
      new THREE.Vector3(0, 0, 9),
      new THREE.Vector3(0, 0, -1),
    );
    expect(ray.intersectObject(mesh!)).toEqual([]);
  });

  // Why this test matters: the material is one for all parts of the city; a
  // rebuild that frees it with one part would take the others' windows.
  it("frees its own geometry and keeps the shared material", () => {
    const [a] = windowObjects(windowsAt([0]));
    const [b] = windowObjects(windowsAt([0]));
    expect(a!.material).toBe(b!.material);
    let freed = 0;
    a!.geometry.addEventListener("dispose", () => freed++);
    const scene = new THREE.Scene().add(a!);
    scene.remove(a!);
    expect(freed).toBe(1);
    expect(a!.userData["sharedResources"]).toBe(true);
  });
});

describe("repackWindowsForCamera", () => {
  // Why this test matters: when the limit cuts, it must cut what is far.
  it("takes the blocks within reach, the nearest first", () => {
    const far = WINDOW_REACH_M + 100;
    const [mesh] = windowObjects(windowsAt([200, 0, far]));
    expect(repackWindowsForCamera(mesh!, cameraAt(0))).toBe(true);
    expect(drawn(mesh!)).toEqual([2, 1]);
    repackWindowsForCamera(mesh!, cameraAt(far));
    expect(drawn(mesh!)).toEqual([3, 1]);
  });

  it("puts a grid at its block's place, in metres", () => {
    const [mesh] = windowObjects(windowsAt([50]));
    repackWindowsForCamera(mesh!, cameraAt(0));
    const place = geometryOf(mesh!).getAttribute("winPlace");
    const span = geometryOf(mesh!).getAttribute("winSpan");
    expect([place.getX(0), place.getY(0), place.getZ(0)]).toEqual([51, 2, 3]);
    expect([span.getX(0), span.getY(0), span.getZ(0)]).toEqual([4, 0, 2.5]);
  });

  // Why this test matters: this runs in every frame; a camera at rest or in
  // small steps must cost one distance, and a resting page no upload.
  it("does nothing for a small step, and nothing for another object", () => {
    const [mesh] = windowObjects(windowsAt([0]));
    repackWindowsForCamera(mesh!, cameraAt(0));
    expect(repackWindowsForCamera(mesh!, cameraAt(5))).toBe(false);
    expect(repackWindowsForCamera(mesh!, cameraAt(50))).toBe(true);
    expect(repackWindowsForCamera(new THREE.Mesh(), cameraAt(0))).toBe(false);
  });
});

describe("setWindowsSunHeight", () => {
  const litAt = (sunUp: number): THREE.Vector4 => {
    setWindowsSunHeight(sunUp);
    const [mesh] = windowObjects(windowsAt([0]));
    const { vertexShader, fragmentShader } = THREE.ShaderLib.standard;
    const shader = { vertexShader, fragmentShader, uniforms: {} };
    (mesh!.material as THREE.Material).onBeforeCompile(
      shader as unknown as THREE.WebGLProgramParametersWithUniforms,
      {} as THREE.WebGLRenderer,
    );
    const { windowLit } = shader.uniforms as {
      windowLit: { value: THREE.Vector4 };
    };
    return windowLit.value.clone();
  };

  // Why this test matters: a lit window by day looks like a yellow sticker, and
  // a town without one at night looks empty.
  it("lights no window by day and more of them the darker it gets", () => {
    expect(litAt(0.8).toArray()).toEqual([0, 0, 0, 0]);
    const [dusk, night] = [litAt(-0.02), litAt(-0.3)];
    expect(dusk.x).toBeGreaterThan(0);
    expect(night.x).toBeGreaterThan(dusk.x);
    expect(Math.max(night.x, night.y, night.z)).toBeLessThan(1);
    setWindowsSunHeight(1);
  });
});
