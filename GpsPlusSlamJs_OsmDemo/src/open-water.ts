/**
 * The exact water near the camera and the fountains' jets, as the 3D view
 * holds them: two draws over the painted ground, and the answer to whether
 * any of it moves in this picture.
 *
 * A FILE OF ITS OWN because `BuildingView` builds a `WebGLRenderer` and
 * cannot be constructed in a unit test; this part needs no GPU.
 *
 * @see open-water.ts.md
 */

import { FountainSpray } from "gps-plus-slam-app-framework/visualization/fountain-spray";
import {
  OpenWaterSurface,
  WATER_SHORE_ATTRIBUTE,
  WATER_SIZE_ATTRIBUTE,
} from "gps-plus-slam-app-framework/visualization/atmosphere/open-water-surface";
import * as THREE from "three";

import type { PartShift } from "./held-city.js";
import { WATER_LIFT_M } from "./layer-order.js";
import type { WaterLook } from "./url-state.js";
import type { CityWater } from "./worker/city-water.js";

/**
 * From where to where the exact water gives way to the paint, metres from the
 * camera. THE PAINT'S SHORE FIRST, then the surface over it: a surface that
 * fades over a shore still drawn as land shows the land.
 */
export const WATER_NEAR = Object.freeze({
  shore: Object.freeze({ fromM: 500, toM: 800 }),
  surface: Object.freeze({ fromM: 800, toM: 1300 }),
  jets: Object.freeze({ fromM: 250, toM: 400 }),
});

/**
 * How near water has to be to move, metres: farther out a wave of 10 m is a
 * few pixels and its movement cannot be told from standing still.
 */
export const WATER_MOVES_M = 450;

/** The longest step of the clock: a pause does not make the waves jump. */
const LONGEST_STEP_S = 0.1;

/** How much of the painted water's colour the depth takes. */
const PAINT_SHARE = 0.55;

/** A sphere of something that moves, in the frame of what was built. */
type Moving = THREE.Sphere;

export class OpenWaterView {
  readonly object = new THREE.Group();
  private readonly water = new OpenWaterSurface({
    near: WATER_NEAR.surface,
    banks: true,
  });
  private readonly depthTint = this.water.material.color.clone();
  private readonly mesh = new THREE.Mesh(
    new THREE.BufferGeometry(),
    this.water.material,
  );
  private readonly spray = new FountainSpray(WATER_NEAR.jets);
  private built: CityWater | undefined;
  private waters: readonly Moving[] = [];
  private jets: readonly Moving[] = [];
  private withModels = true;
  private lastMs: number | undefined;
  private time = 0;
  private readonly frustum = new THREE.Frustum();
  private readonly matrix = new THREE.Matrix4();
  private readonly eye = new THREE.Vector3();
  private readonly sphere = new THREE.Sphere();

  constructor(
    parent: THREE.Object3D,
    private readonly look: Exclude<WaterLook, "paint">,
  ) {
    this.mesh.visible = false;
    this.mesh.name = "open-water";
    // BEFORE every other blended thing: all of them lie over the water.
    this.mesh.renderOrder = -1;
    this.object.add(this.mesh, this.spray.object);
    parent.add(this.object);
  }

  /** Whether the surface is drawn now, over the paint's shore. */
  get isShown(): boolean {
    return this.object.visible && this.mesh.visible;
  }

  /** The waves' clock. */
  get seconds(): number {
    return this.time;
  }

  /**
   * Draws `built`, moved by `shift` into the frame of now; undefined draws
   * none. The same object again moves only. Without the models of the points
   * the jets on them go too, and a basin round such a point has its own.
   */
  show(
    built: CityWater | undefined,
    shift: PartShift | undefined,
    withModels = true,
  ): void {
    const isNew = built !== this.built;
    if (isNew) this.take(built);
    if (isNew || withModels !== this.withModels) {
      this.withModels = withModels;
      this.takeJets(built?.jets ?? []);
    }
    if (shift === undefined) return;
    this.mesh.position.set(shift.x, shift.up + WATER_LIFT_M, -shift.y);
    this.spray.object.position.set(shift.x, shift.up, -shift.y);
  }

  private take(built: CityWater | undefined): void {
    this.built = built;
    const surface = built?.surface;
    const geometry = new THREE.BufferGeometry();
    if (surface !== undefined && surface.indices.length > 0) {
      const attribute = (array: Float32Array, size: number) =>
        new THREE.BufferAttribute(array, size);
      geometry.setAttribute("position", attribute(surface.positions, 3));
      geometry.setAttribute(WATER_SIZE_ATTRIBUTE, attribute(surface.waves, 1));
      geometry.setAttribute(
        WATER_SHORE_ATTRIBUTE,
        attribute(surface.shoreM, 1),
      );
      geometry.setAttribute("normal", attribute(upNormals(surface.waves), 3));
      geometry.setIndex(new THREE.BufferAttribute(surface.indices, 1));
    }
    this.mesh.geometry.dispose();
    this.mesh.geometry = geometry;
    this.mesh.visible = geometry.index !== null;
    const { blocks } = surface ?? { blocks: new Float32Array(0) };
    this.waters = Array.from({ length: blocks.length / 4 }, (_, i) => {
      const [x, y, z, radius] = blocks.subarray(i * 4, i * 4 + 4);
      return new THREE.Sphere(new THREE.Vector3(x, y, z), radius);
    });
  }

  private takeJets(all: CityWater["jets"]): void {
    const hidden = this.withModels ? "without-models" : "with-models";
    const jets = all
      .filter(({ shown }) => shown !== hidden)
      .map(({ x, y, baseM, heightM }) => ({ x, y: baseM, z: -y, heightM }));
    this.spray.setJets(jets);
    this.jets = jets.map(
      ({ x, y, z, heightM }) =>
        new THREE.Sphere(new THREE.Vector3(x, y + heightM / 2, z), heightM),
    );
  }

  /** The scheme's painted water, sRGB: the depth leans towards it. */
  setPaint(rgb: number): void {
    this.water.material.color
      .copy(this.depthTint)
      .lerp(new THREE.Color(rgb), PAINT_SHARE);
  }

  /**
   * Once per frame, before it is drawn: `isWanted` is whether the painted
   * ground is there to lie on. From too far away nothing is drawn at all.
   */
  follow(camera: THREE.Camera, isWanted: boolean): void {
    this.object.visible = isWanted && this.built !== undefined;
    if (!this.object.visible) return;
    camera.getWorldPosition(this.eye);
    this.object.updateWorldMatrix(true, true);
    this.mesh.visible = this.waters.some(
      (block) =>
        this.sphere
          .copy(block)
          .applyMatrix4(this.mesh.matrixWorld)
          .distanceToPoint(this.eye) < WATER_NEAR.surface.toM,
    );
  }

  /** Once per frame, before it is drawn; `atMs` on the frames' clock. */
  advance(atMs: number): void {
    const step = (atMs - (this.lastMs ?? atMs)) / 1000;
    this.lastMs = atMs;
    if (this.look === "still" || !(step > 0)) return;
    const seconds = Math.min(step, LONGEST_STEP_S);
    this.time += seconds;
    this.water.update(seconds);
    this.spray.setTime(this.time);
  }

  /** Whether water or a jet that moves is near and in the picture. */
  wantsFrame(camera: THREE.Camera): boolean {
    if (this.look === "still" || !this.object.visible) return false;
    camera.getWorldPosition(this.eye);
    this.matrix.multiplyMatrices(
      camera.projectionMatrix,
      camera.matrixWorldInverse,
    );
    this.frustum.setFromProjectionMatrix(this.matrix);
    this.object.updateWorldMatrix(true, true);
    const isSeen = (
      things: readonly Moving[],
      of: THREE.Object3D,
      withinM: number,
    ): boolean =>
      things.some((thing) => {
        const at = this.sphere.copy(thing).applyMatrix4(of.matrixWorld);
        return (
          at.distanceToPoint(this.eye) < withinM &&
          this.frustum.intersectsSphere(at)
        );
      });
    return (
      isSeen(this.waters, this.mesh, WATER_MOVES_M) ||
      isSeen(this.jets, this.spray.object, WATER_NEAR.jets.fromM)
    );
  }

  dispose(): void {
    this.object.removeFromParent();
    this.mesh.geometry.dispose();
    this.water.dispose();
    this.spray.dispose();
  }
}

/** The shader brings its own waves; three wants a normal to start from. */
function upNormals({ length }: Float32Array): Float32Array {
  const normals = new Float32Array(length * 3);
  for (let i = 1; i < normals.length; i += 3) normals[i] = 1;
  return normals;
}
