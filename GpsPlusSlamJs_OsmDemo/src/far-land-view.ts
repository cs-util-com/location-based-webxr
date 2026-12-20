/**
 * Draws the land around the city's ground: one mesh, the land in the
 * ground's own material (so it wears every ground mode and every scheme the
 * ground does) and the sea in the scheme's water colour.
 *
 * @see far-land-view.ts.md
 */

import * as THREE from "three";

import type { FarLandMesh } from "./worker/far-land-mesh.js";

/** The camera's far plane while the far land is drawn, metres. */
export const FAR_LAND_VIEW_M = 24_000;

/**
 * Where the haze over the far land begins, metres. Just past the city's
 * ground: each range of hills then stands paler than the one before, and a
 * plain fades out. From 14 km on the land stays one flat green until it ends.
 */
export const FAR_LAND_HAZE_FROM_M = 6000;

export class FarLandView {
  private readonly water = new THREE.MeshStandardMaterial({
    color: 0x000000,
    roughness: 1,
    metalness: 0,
  });
  private mesh: THREE.Mesh | undefined;
  private held: FarLandMesh | undefined;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly groundMaterial: THREE.Material,
    private readonly hazeFromM: number = FAR_LAND_HAZE_FROM_M,
  ) {}

  /** Replaces the land, or takes it away. */
  set(land: FarLandMesh | undefined): void {
    this.mesh?.geometry.dispose();
    this.mesh?.removeFromParent();
    this.mesh = undefined;
    this.held = land;
    if (land === undefined) return;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      "position",
      new THREE.BufferAttribute(land.positions, 3),
    );
    geometry.setAttribute("normal", new THREE.BufferAttribute(land.normals, 3));
    geometry.setIndex(new THREE.BufferAttribute(land.indices, 1));
    geometry.addGroup(0, land.landIndices, 0);
    geometry.addGroup(
      land.landIndices,
      land.indices.length - land.landIndices,
      1,
    );
    const mesh = new THREE.Mesh(geometry, [this.groundMaterial, this.water]);
    mesh.name = "far-land";
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(land.centreEnu.x, 0, -land.centreEnu.y);
    // Nothing on it can be picked: a click there goes on past it, as it did
    // into the haze.
    mesh.raycast = () => undefined;
    this.scene.add(mesh);
    this.mesh = mesh;
  }

  /** The scheme's water, sRGB `0xrrggbb`. */
  setWaterColour(rgb: number): void {
    this.water.color.setHex(rgb);
  }

  /**
   * Shows or hides the land, and says where the haze must close over its
   * end while it is drawn; `undefined` when nothing is.
   */
  show(wanted: boolean):
    | {
        readonly centre: { readonly x: number; readonly z: number };
        readonly innerM: number;
        readonly outerM: number;
      }
    | undefined {
    if (this.mesh === undefined || this.held === undefined) return undefined;
    this.mesh.visible = wanted;
    if (!wanted) return undefined;
    const { x, z } = this.mesh.position;
    const outerM = this.held.extentM;
    return { centre: { x, z }, innerM: this.hazeFromM, outerM };
  }

  dispose(): void {
    this.set(undefined);
    this.water.dispose();
  }
}
