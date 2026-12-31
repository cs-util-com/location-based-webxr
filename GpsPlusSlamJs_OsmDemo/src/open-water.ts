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
  OPEN_WATER_ATTRIBUTES,
  OpenWaterSurface,
} from "gps-plus-slam-app-framework/visualization/atmosphere/open-water-surface";
import * as THREE from "three";

import { partShift, type PartShift } from "./held-city.js";
import { WATER_LIFT_M } from "./layer-order.js";
import type { WaterLook } from "./url-state.js";
import type { CityWater } from "./worker/city-water.js";
import type { CityPlacement } from "./worker/protocol.js";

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

/**
 * How far from its first place the pattern of the waves is still followed,
 * metres. Farther on numbers lose their last digits, and nobody sees both
 * places at once.
 */
const PATTERN_REACH_M = 20_000;

/** The frame the water was built in, and its shift into the frame of now. */
export interface PlacedWater {
  readonly placement: CityPlacement;
  readonly shift: PartShift;
}

/** A sphere of something that moves, in the frame of what was built. */
type Moving = THREE.Sphere;

export class OpenWaterView {
  readonly object = new THREE.Group();
  private readonly water = new OpenWaterSurface({ near: WATER_NEAR.surface });
  private readonly mesh = new THREE.Mesh(
    new THREE.BufferGeometry(),
    this.water.material,
  );
  private readonly spray = new FountainSpray(WATER_NEAR.jets);
  private built: CityWater | undefined;
  /** The frame the pattern of the waves began in. */
  private patternFrame: CityPlacement | undefined;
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

  /** The surface's material, for a look on trial to patch. */
  get material(): THREE.Material {
    return this.water.material;
  }

  /** The waves' clock. */
  get seconds(): number {
    return this.time;
  }

  /**
   * Draws `built` where `placed` says; undefined draws none. The same object again moves only. Without the models of the points
   * the jets on them go too, and a basin round such a point has its own.
   */
  show(
    built: CityWater | undefined,
    placed: PlacedWater | undefined,
    withModels = true,
  ): void {
    const isNew = built !== this.built;
    if (isNew) this.take(built);
    if (isNew || withModels !== this.withModels) {
      this.withModels = withModels;
      this.takeJets(built?.jets ?? []);
    }
    if (placed === undefined) return;
    const { placement, shift } = placed;
    this.keepPattern(placement);
    this.mesh.position.set(shift.x, shift.up + WATER_LIFT_M, -shift.y);
    this.spray.object.position.set(shift.x, shift.up, -shift.y);
  }

  /** The waves stay where they are when the water comes in another frame. */
  private keepPattern(placement: CityPlacement): void {
    this.patternFrame ??= placement;
    let from = partShift(placement, this.patternFrame);
    if (Math.hypot(from.x, from.y) > PATTERN_REACH_M) {
      this.patternFrame = placement;
      from = partShift(placement, placement);
    }
    this.water.setPatternOrigin(from.x, -from.y);
  }

  private take(built: CityWater | undefined): void {
    this.built = built;
    const surface = built?.surface;
    const geometry = new THREE.BufferGeometry();
    if (surface !== undefined && surface.indices.length > 0) {
      const attribute = (array: Float32Array, size: number) =>
        new THREE.BufferAttribute(array, size);
      geometry.setAttribute("position", attribute(surface.positions, 3));
      const names = OPEN_WATER_ATTRIBUTES;
      geometry.setAttribute(names.waves, attribute(surface.waves, 1));
      geometry.setAttribute(names.shoreM, attribute(surface.shoreM, 1));
      geometry.setAttribute(names.surf, attribute(surface.surf, 1));
      geometry.setAttribute(names.wake, attribute(surface.wake, 1));
      geometry.setAttribute(names.flow, attribute(surface.flow, 2));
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

  /** The scheme's painted water, sRGB: far off the surface leans towards it. */
  setPaint(rgb: number): void {
    this.water.setPaint(rgb);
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
    this.water.setTime(this.time);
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
