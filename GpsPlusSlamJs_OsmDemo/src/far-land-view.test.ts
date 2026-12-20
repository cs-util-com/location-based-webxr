/**
 * The far land on the page: how it is drawn, and what the view does to its
 * far plane and haze while it is.
 *
 * Why these tests matter: the far plane and the haze belong to the whole
 * picture, so a view that does not put them back exactly changes the page for
 * everybody who never asked for the land.
 */

import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";

import { HAZE_START_RATIO } from "./atmosphere-rig.js";
import { BuildingView } from "./building-view.js";
import {
  FAR_LAND_HAZE_FROM_M,
  FAR_LAND_VIEW_M,
  FarLandView,
} from "./far-land-view.js";
import type { FarLandMesh } from "./worker/far-land-mesh.js";

const land = (): FarLandMesh => ({
  positions: new Float32Array([0, 0, 1, 9, 0, 2, 0, 9, 3]),
  normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
  indices: new Uint32Array([0, 1, 2, 0, 2, 1]),
  landIndices: 3,
  centreEnu: { x: 3, y: 4 },
  datum: 0,
  extentM: 19_968,
});

describe("FarLandView", () => {
  // WHY: a hill drawn in other axes than the ground's lies in the wrong
  // place; the ground's point (x, y, height) is the scene's (x, height, -y).
  it("lies where the ground lies, in the ground's own material", () => {
    const scene = new THREE.Scene();
    const ground = new THREE.MeshStandardMaterial();
    const far = new FarLandView(scene, ground);
    far.set(land());
    scene.updateMatrixWorld(true);
    const mesh = scene.children[0] as THREE.Mesh;
    const second = new THREE.Vector3(9, 0, 2).applyMatrix4(mesh.matrixWorld);
    expect(second.x).toBeCloseTo(12);
    expect(second.y).toBeCloseTo(2);
    expect(second.z).toBeCloseTo(-4);
    const [dry, sea] = mesh.material as THREE.MeshStandardMaterial[];
    expect(dry).toBe(ground);
    far.setWaterColour(0x123456);
    expect(sea?.color.getHex()).toBe(0x123456);
    expect(mesh.geometry.groups).toEqual([
      { start: 0, count: 3, materialIndex: 0 },
      { start: 3, count: 3, materialIndex: 1 },
    ]);
  });

  // WHY: every step of the user brings a new mesh of megabytes; the old one
  // must leave the GPU, and the ground's material must not go with it.
  it("frees the mesh it replaces and leaves the ground's material", () => {
    const scene = new THREE.Scene();
    const ground = new THREE.MeshStandardMaterial();
    const gone = vi.fn();
    ground.addEventListener("dispose", gone);
    const far = new FarLandView(scene, ground);
    far.set(land());
    const freed = vi.fn();
    (scene.children[0] as THREE.Mesh).geometry.addEventListener(
      "dispose",
      freed,
    );
    far.set(land());
    expect(freed).toHaveBeenCalledTimes(1);
    expect(scene.children).toHaveLength(1);
    far.dispose();
    expect(scene.children).toHaveLength(0);
    expect(gone).not.toHaveBeenCalled();
  });
});

/** A view with only what its reach needs: a real one needs WebGL. */
function bareView(own: { farHazeM?: number; usingFallback?: boolean } = {}) {
  const setGroundRim = vi.fn();
  const atmosphere = {
    setGroundRim,
    hazeStartRatio: HAZE_START_RATIO,
    usingFallback: own.usingFallback ?? false,
  };
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0, 1, 2);
  const view = Object.assign(Object.create(BuildingView.prototype) as object, {
    atmosphere,
    scene,
    camera: new THREE.PerspectiveCamera(),
    container: { dataset: {} },
    ground: new THREE.Mesh(),
    groundMaterial: new THREE.MeshStandardMaterial(),
    displacement: "cpu",
    groundDebug: false,
    requestFrame: () => undefined,
    farHazeM: own.farHazeM,
    groundRim: { centre: { x: 3, z: -4 }, extentM: 5568 },
  }) as unknown as BuildingView;
  const reach = () => ({
    far: view.farPlaneM(),
    near: view.fogNearM(),
    rim: setGroundRim.mock.lastCall,
  });
  return { view, scene, atmosphere, setGroundRim, reach };
}

describe("BuildingView.setFarLand", () => {
  // WHY: without the land the white haze is today's, to the metre, also
  // after a land has come and gone.
  it("reaches to the horizon with the land and exactly as before without", () => {
    const { view, setGroundRim, reach } = bareView();
    view.setFarPlane(5600);
    view.setFarLand(undefined);
    expect(reach()).toEqual({ far: 5600, near: 5600 * 0.66, rim: undefined });
    expect(setGroundRim).not.toHaveBeenCalled();
    view.setFarLand(land());
    expect(reach()).toEqual({
      far: FAR_LAND_VIEW_M,
      near: FAR_LAND_HAZE_FROM_M,
      rim: [{ x: 3, z: -4 }, 19_968, FAR_LAND_HAZE_FROM_M],
    });
    view.setFarLand(undefined);
    expect(reach()).toEqual({
      far: 5600,
      near: 5600 * 0.66,
      rim: [{ x: 3, z: -4 }, 5568],
    });
  });

  // WHY: the dial and the light dialog still work while the land is drawn:
  // the dial's own distance must be there when the land goes.
  it("keeps the dial and the dialog's haze start in force", () => {
    const { view, atmosphere, reach } = bareView();
    view.setFarLand(land());
    view.setFarPlane(2400);
    expect(reach().far).toBe(FAR_LAND_VIEW_M);
    atmosphere.hazeStartRatio = HAZE_START_RATIO / 2;
    view.setFarPlane(30_000);
    expect(reach().far).toBe(30_000);
    expect(reach().near).toBeCloseTo(FAR_LAND_HAZE_FROM_M / 2);
    view.setFarLand(undefined);
    expect(reach().far).toBe(30_000);
  });

  // WHY: a haze that starts past its own end is undefined in the shader and
  // breaks the picture on some GPUs; the link and the dialog together reach it.
  it("never starts the haze past its end", () => {
    const { view, scene, atmosphere, setGroundRim } = bareView({
      farHazeM: 19_000,
    });
    atmosphere.hazeStartRatio = 0.9;
    view.setFarLand(land());
    const fog = scene.fog as THREE.Fog;
    expect(fog.near).toBeLessThan(19_968);
    const [, outerM, innerM] = setGroundRim.mock.lastCall as [
      unknown,
      number,
      number,
    ];
    expect(innerM).toBeLessThan(outerM);
    expect(innerM).toBe(fog.near);
  });

  // WHY: without the sky's shader there is only the stock fog, and one that
  // ends at the far plane leaves the land's end standing as an edge.
  it("ends the stock fog where the land ends", () => {
    const { view, scene } = bareView({ usingFallback: true });
    view.setFarPlane(5600);
    view.setFarLand(land());
    expect((scene.fog as THREE.Fog).far).toBe(19_968);
    expect(view.farPlaneM()).toBe(FAR_LAND_VIEW_M);
    view.setFarLand(undefined);
    expect((scene.fog as THREE.Fog).far).toBe(5600);
  });

  // WHY: hidden ground with land around it is a hole with a rim of hills.
  it("hides with the ground", () => {
    const { view, scene, reach } = bareView();
    view.setFarPlane(5600);
    view.setFarLand(land());
    view.setGroundDisplacement("none");
    expect(scene.children[0]?.visible).toBe(false);
    expect(reach().far).toBe(5600);
    view.setGroundDisplacement("cpu");
    expect(scene.children[0]?.visible).toBe(true);
    expect(reach().far).toBe(FAR_LAND_VIEW_M);
  });
});
