import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";

import { drawNearOnly } from "./near-instances.js";

describe("an instanced mesh that draws only what is near", () => {
  const camera = new THREE.PerspectiveCamera();
  const setUp = (again?: () => void) => {
    const mesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(),
      new THREE.MeshBasicMaterial(),
      5,
    );
    let near = 3;
    const pack = vi.fn(() => near);
    drawNearOnly(mesh, 8, pack, again);
    const draw = (x: number) => {
      camera.position.set(x, 0, 0);
      camera.updateMatrixWorld();
      (mesh.onBeforeRender as (...args: unknown[]) => void)(null, null, camera);
    };
    return { mesh, pack, draw, now: (count: number) => (near = count) };
  };

  // WHY THIS TEST MATTERS: three uploads the buffers before this hook runs, so
  // the frame that picks still draws the old ones. A new count over old places
  // shows things where none belong, for one frame at every few steps.
  it("takes the new count only when its places are on the card", () => {
    const again = vi.fn();
    const { mesh, draw, now } = setUp(again);
    draw(0);
    expect(mesh.count).toBe(0);
    expect(again).toHaveBeenCalledTimes(1);
    draw(0);
    expect(mesh.count).toBe(3);
    now(5);
    draw(20);
    expect(mesh.count).toBe(3);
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
