/**
 * The exact water near the camera and the fountains' jets, as a 3D view holds
 * them: two draws over the ground, and the answer to whether any of it moves in
 * this picture. The drawing half of the water that every app with a city uses;
 * `buildCityWater` of the Osm library is the building half.
 *
 * @see open-water-view.ts.md
 */

import { FountainSpray } from "gps-plus-slam-app-framework/visualization/fountain-spray";
import {
  OPEN_WATER_ATTRIBUTES,
  OpenWaterSurface,
  type OpenWaterBox,
  type OpenWaterOptions,
  type OpenWaterRim,
} from "gps-plus-slam-app-framework/visualization/atmosphere/open-water-surface";
import * as THREE from "three";

/** A city's water as its worker built it (the Osm library's `CityWater`). */
export interface CityWater {
  readonly surface: {
    readonly positions: Float32Array;
    readonly waves: Float32Array;
    readonly shoreM: Float32Array;
    readonly surf: Float32Array;
    readonly flow: Float32Array;
    readonly wake: Float32Array;
    readonly indices: Uint32Array;
    readonly blocks: Float32Array;
  };
  readonly jets: readonly {
    readonly x: number;
    readonly y: number;
    readonly baseM: number;
    readonly heightM: number;
    readonly shown: "always" | "with-models" | "without-models";
  }[];
  /** Where the surface is cut off, east and north metres in its frame. */
  readonly box: {
    readonly minX: number;
    readonly minY: number;
    readonly maxX: number;
    readonly maxY: number;
  };
}

/** How the exact water is drawn: standing still or moving. */
export type OpenWaterLook = "still" | "moving";

/** What coordinates mean: where their frame lies, and their height's zero. */
interface WaterPlacement {
  readonly frameOrigin: { readonly lat: number; readonly lng: number };
  readonly referenceHeightM?: number;
}

/** Metres to add to something built in one frame to stand right in another. */
interface WaterShift {
  readonly x: number;
  readonly y: number;
  readonly up: number;
}

/** What the app says about its ground. */
export interface OpenWaterGround {
  /** How far over the levelled ground the surface is drawn, metres. */
  readonly liftM: number;
  /** From the frame `built` into the frame `now`; one frame for ever: none. */
  readonly shiftBetween?: (
    built: WaterPlacement,
    now: WaterPlacement,
  ) => WaterShift;
  /** Where the surface ends; left out: `WATER_NEAR.surface`, over a paint. */
  readonly surface?: OpenWaterOptions;
}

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
  readonly placement: WaterPlacement;
  readonly shift: WaterShift;
}

const NO_SHIFT: WaterShift = Object.freeze({ x: 0, y: 0, up: 0 });

/** The box of `built` in the axes of its surface: north is -z. */
export function boxOf({ box }: CityWater): OpenWaterBox {
  const { minX, minY, maxX, maxY } = box;
  return { minX, minZ: -maxY, maxX, maxZ: -minY };
}

/** A sphere of something that moves, in the frame of what was built. */
type Moving = THREE.Sphere;

export class OpenWaterView {
  readonly object = new THREE.Group();
  private readonly water: OpenWaterSurface;
  private readonly mesh: THREE.Mesh;
  /** Farther than this from the camera there is nothing of the surface, metres. */
  private readonly goneM: number;
  private readonly spray = new FountainSpray(WATER_NEAR.jets);
  private built: CityWater | undefined;
  /** The frame the pattern of the waves began in. */
  private patternFrame: WaterPlacement | undefined;
  private waters: readonly Moving[] = [];
  private jets: readonly Moving[] = [];
  private withModels = true;
  private lastMs: number | undefined;
  private time = 0;
  private readonly frustum = new THREE.Frustum();
  private readonly matrix = new THREE.Matrix4();
  private readonly eye = new THREE.Vector3();
  private readonly sphere = new THREE.Sphere();

  private readonly look: OpenWaterLook;
  private readonly ground: OpenWaterGround;

  constructor(
    parent: THREE.Object3D,
    look: OpenWaterLook,
    ground: OpenWaterGround,
  ) {
    this.look = look;
    this.ground = ground;
    const { surface = { near: WATER_NEAR.surface } } = ground;
    this.water = new OpenWaterSurface(surface);
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), this.water.material);
    this.goneM = surface.near.toM;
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

  /** The surface's triangles: another object after another water was shown. */
  get geometry(): THREE.BufferGeometry {
    return this.mesh.geometry;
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
    this.mesh.position.set(shift.x, shift.up + this.ground.liftM, -shift.y);
    this.spray.object.position.set(shift.x, shift.up, -shift.y);
  }

  /** The waves stay where they are when the water comes in another frame. */
  private keepPattern(placement: WaterPlacement): void {
    const { shiftBetween = () => NO_SHIFT } = this.ground;
    this.patternFrame ??= placement;
    let from = shiftBetween(placement, this.patternFrame);
    if (Math.hypot(from.x, from.y) > PATTERN_REACH_M) {
      this.patternFrame = placement;
      from = NO_SHIFT;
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
    if (built !== undefined) this.water.setRimBox(boxOf(built));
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

  /** How far inside its box the surface's rim begins (`surface.rim`). */
  setRimReach(reach: Pick<OpenWaterRim, "leanM" | "fadeM">): void {
    this.water.setRimReach(reach);
  }

  /** The scheme's painted water, sRGB: far off the surface leans towards it. */
  setPaint(rgb: number): void {
    this.water.setPaint(rgb);
  }

  /**
   * Once per frame, before it is drawn: `isWanted` is whether the ground it
   * lies on is there. From too far away nothing is drawn at all.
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
          .distanceToPoint(this.eye) < this.goneM,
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
