// Beads along a path, like a photograph with many flashes.

import {
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  type Scene,
  SphereGeometry,
} from "three";

import type { Vec3 } from "./room";

const M = new Matrix4();

export class Beads {
  private readonly mesh: InstancedMesh<SphereGeometry, MeshBasicMaterial>;
  private n = 0;

  constructor(
    private readonly scene: Scene,
    color: number,
    size: number,
    private readonly max = 260,
  ) {
    this.mesh = new InstancedMesh(
      new SphereGeometry(size, 10, 8),
      new MeshBasicMaterial({ color }),
      max,
    );
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
  }

  /** Makes one bead larger (or, with 1, as before). */
  swell(i: number, p: Vec3, size: number): void {
    this.mesh.setMatrixAt(i, M.makeScale(size, size, size).setPosition(...p));
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  /** A full string of beads forgets its oldest one. */
  add(p: Vec3): void {
    this.swell(this.n++ % this.max, p, 1);
    this.mesh.count = Math.min(this.n, this.max);
  }

  clear(): void {
    this.n = 0;
    this.mesh.count = 0;
  }

  remove(): void {
    this.scene.remove(this.mesh);
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.mesh.dispose();
  }
}
