import * as THREE from "three";
import { repackBeforeRender } from "osm-h3/three";
import { describe, expect, it, vi } from "vitest";

import { drawNearOnly, repackNearInstances } from "./near-instances.js";

describe("an instanced mesh that draws only what is near", () => {
  const setUp = () => {
    const camera = new THREE.PerspectiveCamera();
    const mesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(),
      new THREE.MeshBasicMaterial(),
      5,
    );
    const scene = new THREE.Scene();
    scene.add(mesh);
    repackBeforeRender(scene, repackNearInstances);
    let near = 3;
    const pack = vi.fn(() => near);
    drawNearOnly(mesh, 8, pack);
    /** What three does first in a render: matrices, then the scene's hook. */
    const draw = (x: number) => {
      camera.position.set(x, 0, 0);
      camera.updateMatrixWorld();
      (scene.onBeforeRender as (...args: unknown[]) => void)(
        null,
        scene,
        camera,
      );
    };
    return { mesh, pack, draw, now: (count: number) => (near = count) };
  };

  // WHY THIS TEST MATTERS: a page at rest draws one frame after a rebuild and
  // no second. Picked any later than the scene's hook, that frame shows
  // nothing, and stays.
  it("has the near ones in the first frame, and in the frame of a jump", () => {
    const { mesh, draw, now } = setUp();
    draw(0);
    expect(mesh.count).toBe(3);
    now(5);
    draw(20);
    expect(mesh.count).toBe(5);
  });

  // WHY THIS TEST MATTERS: picking walks every item of a city, and must not
  // happen in every frame of a camera at rest.
  it("picks again only after the camera has moved far enough", () => {
    const { pack, draw } = setUp();
    draw(0);
    draw(0);
    draw(7);
    expect(pack).toHaveBeenCalledTimes(1);
    draw(9);
    expect(pack).toHaveBeenCalledTimes(2);
  });
});
