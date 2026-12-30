import * as THREE from "three";
import { describe, expect, it } from "vitest";

import type { FurniturePlacement } from "../mesh/street-furniture.js";
import type { TreePlacement } from "../mesh/trees.js";
import { repackBeforeRender, repackInstancesFor } from "./before-render.js";
import { streetFurnitureObjects } from "./street-furniture.js";
import { trunkTreeObjects } from "./trunk-trees.js";

/**
 * WHY THESE TESTS MATTER. three uploads a mesh's instance buffers when it
 * collects what to draw, and only then calls the mesh's own `onBeforeRender`.
 * A sort in that hook is drawn a frame late: the first frame after a rebuild
 * shows no trees and one unplaced trunk at the origin, and a page that draws
 * on demand keeps that picture. The fake below copies the buffers when three
 * does, so what it reports is what the graphics card would draw.
 */
function fakeRenderer() {
  const card = new Map<
    THREE.InstancedMesh,
    { version: number; matrices: Float32Array }
  >();
  let uploads = 0;
  const upload = (mesh: THREE.InstancedMesh) => {
    const { version, array } = mesh.instanceMatrix;
    if (card.get(mesh)?.version === version) return;
    uploads++;
    card.set(mesh, { version, matrices: Float32Array.from(array) });
  };
  return {
    uploads: () => uploads,
    /** One frame in three's order; the x of every instance drawn, per mesh. */
    render(scene: THREE.Scene, camera: THREE.Camera): number[][] {
      const renderer = {} as THREE.WebGLRenderer;
      scene.updateMatrixWorld();
      camera.updateMatrixWorld();
      const hook = scene.onBeforeRender as (...args: unknown[]) => void;
      hook.call(scene, renderer, scene, camera, null);
      const meshes: THREE.InstancedMesh[] = [];
      scene.traverseVisible((o) => {
        if (o instanceof THREE.InstancedMesh) meshes.push(o);
      });
      meshes.forEach(upload);
      return meshes.map((mesh) => {
        const own = mesh.onBeforeRender as (...args: unknown[]) => void;
        own.call(mesh, renderer, scene, camera, mesh.geometry, mesh.material);
        const { matrices } = card.get(mesh)!;
        return Array.from(
          { length: mesh.count },
          (_, i) => matrices[i * 16 + 12] ?? NaN,
        );
      });
    },
  };
}

const tree = (x: number): TreePlacement => ({
  feature: `node/${x}`,
  position: { x, y: 0 },
  groundHeightM: 0,
  heightM: 14,
  crownDiameterM: 9,
  variant: "broadleaved",
  rotationY: 0,
  colour: 0x447744,
});

const lamp = (x: number): FurniturePlacement => ({
  key: `node/${x}`,
  kind: "lamp",
  model: "lamp",
  position: { x, y: 0 },
  groundHeightM: 0,
  yawRad: 0,
  heightM: 5,
  guessed: [],
});

function setUp() {
  const scene = new THREE.Scene();
  repackBeforeRender(scene);
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(0, 7, 0);
  return { scene, camera, renderer: fakeRenderer() };
}

describe("repackBeforeRender", () => {
  it("draws every tree at its place in the first frame after a rebuild", () => {
    const { scene, camera, renderer } = setUp();
    // Order: near crown, far crown, near trunk, far trunk.
    scene.add(...trunkTreeObjects([tree(10), tree(20), tree(300)]));
    expect(renderer.render(scene, camera)).toEqual([
      [10, 20],
      [300],
      [10, 20],
      [300],
    ]);
  });

  it("draws every lamp within the cut in the first frame after a rebuild", () => {
    const { scene, camera, renderer } = setUp();
    scene.add(...streetFurnitureObjects([lamp(300), lamp(10), lamp(20)]));
    expect(renderer.render(scene, camera)).toEqual([[10, 20]]);
  });

  // A camera that stops after a jump must not leave the old street's items.
  it("draws the new order in the frame the camera moved in", () => {
    const { scene, camera, renderer } = setUp();
    scene.add(...streetFurnitureObjects([lamp(10), lamp(300)]));
    renderer.render(scene, camera);
    camera.position.x = 300;
    expect(renderer.render(scene, camera)).toEqual([[300]]);
  });

  // A resting page must stay at rest: the right picture needs no second
  // frame, and a repeated frame sends nothing to the card again.
  it("has nothing left to do in the next frame of a still camera", () => {
    const { scene, camera, renderer } = setUp();
    scene.add(
      ...trunkTreeObjects([tree(10), tree(300)]),
      ...streetFurnitureObjects([lamp(10)]),
    );
    const first = renderer.render(scene, camera);
    const uploads = renderer.uploads();
    expect(repackInstancesFor(scene, camera)).toBe(0);
    expect(renderer.render(scene, camera)).toEqual(first);
    expect(renderer.uploads()).toBe(uploads);
  });
});

describe("repackInstancesFor", () => {
  // The city may stand under a moved parent; the distance is in its metres.
  it("takes the camera in each mesh's own frame", () => {
    const { scene, camera, renderer } = setUp();
    const parent = new THREE.Group();
    parent.position.set(-300, 0, 0);
    parent.add(...streetFurnitureObjects([lamp(0), lamp(310)]));
    scene.add(parent);
    expect(renderer.render(scene, camera)).toEqual([[310]]);
  });

  // What is hidden (the lamps in AR) must cost no sort.
  it("leaves hidden objects and foreign meshes alone", () => {
    const { scene, camera } = setUp();
    const hidden = new THREE.Group();
    hidden.visible = false;
    hidden.add(...streetFurnitureObjects([lamp(1)]));
    const foreign = new THREE.InstancedMesh(
      new THREE.BoxGeometry(),
      new THREE.MeshBasicMaterial(),
      2,
    );
    scene.add(hidden, foreign);
    expect(repackInstancesFor(scene, camera)).toBe(0);
    expect(foreign.count).toBe(2);
  });

  // A consumer's own near meshes are packed in the same walk; what the library
  // knows itself must not be handed over, or it would be packed twice.
  it("asks a consumer's repack for every other instanced mesh", () => {
    const { scene, camera } = setUp();
    const own = new THREE.InstancedMesh(
      new THREE.BoxGeometry(),
      new THREE.MeshBasicMaterial(),
      2,
    );
    scene.add(own, ...streetFurnitureObjects([lamp(1)]));
    const asked: THREE.Object3D[] = [];
    const also = (object: THREE.Object3D) => asked.push(object) > 0;
    expect(repackInstancesFor(scene, camera, also)).toBe(2);
    expect(asked).toEqual([own]);
  });
});
