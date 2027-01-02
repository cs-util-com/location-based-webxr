/**
 * What moves in the city, as a 3D view holds it: one clock, one shader, and
 * per kind of life an actor that says for each frame where its things are.
 *
 * A NEW KIND is a file with a `LifeActor` and a line in `LIFE_ACTORS`. It
 * asks the stage what is in sight and puts copies of its models there; the
 * limits, the fading, the shadows and the frames are the stage's.
 *
 * @see life-view.ts.md
 */

import * as THREE from "three";

import type { CityLife } from "../mesh/city-life.js";
import { birdActor } from "./life-birds.js";
import type { LifeModel } from "./life-model.js";
import {
  lifeMaterial,
  lifeShadowMaterial,
  type LifeUniforms,
} from "./life-shader.js";
import {
  LifeShadows,
  LifeSwarm,
  type LifeCopy,
  type LifeShadow,
} from "./life-swarm.js";

/** What an actor knows of a frame, and what it can do. */
export interface LifeStage {
  /** Seconds since the clock began. */
  readonly seconds: number;
  /** 0 by day to 1 at night. */
  readonly night: number;
  /** How far a place is from the eye, metres. */
  awayM(x: number, y: number, z: number): number;
  /** Whether a part of a sphere is in the picture and within `reachM`. */
  sees(
    x: number,
    y: number,
    z: number,
    radius: number,
    reachM: number,
  ): boolean;
  /** Whether a sphere comes within `reachM` before the next `choose`. */
  isNear(
    x: number,
    y: number,
    z: number,
    radius: number,
    reachM: number,
  ): boolean;
  /**
   * Draws a copy in this frame, if it is in sight. Something that stands
   * still says so: it asks for no further frame.
   */
  put(
    model: LifeModel,
    copy: LifeCopy,
    of?: { readonly shadow?: LifeShadow; readonly isStill?: boolean },
  ): void;
}

/** One kind of life. */
export interface LifeActor {
  /** A new life, or the camera went on: keeps what is near. */
  choose(life: CityLife, stage: LifeStage): void;
  /** Once per frame: puts its copies. */
  act(stage: LifeStage): void;
}

/** Every kind of life by its name. */
const LIFE_ACTORS: Readonly<Record<string, () => LifeActor>> = {
  birds: birdActor,
};

/** The camera moves this far before what is near is chosen again, metres. */
const STEP_M = 12;
/** The longest step of the clock: a hidden page does not make things jump. */
const LONGEST_STEP_S = 0.1;
/** A copy dissolves over this last share of how far it is seen. */
const FADES_OVER = 0.2;

/** What the last frame drew, for readouts and tests. */
export interface LifeDrawn {
  readonly draws: number;
  readonly copies: number;
  readonly triangles: number;
}

export class LifeView implements LifeStage {
  readonly object = new THREE.Group();
  private readonly uniforms: LifeUniforms = {
    uLifeNight: { value: 0 },
    uLifeSun: { value: new THREE.Vector3(0.4, 0.8, 0.4).normalize() },
  };
  private readonly material = lifeMaterial(this.uniforms);
  private readonly dark = lifeShadowMaterial(this.uniforms);
  private readonly shadows = new LifeShadows(this.dark);
  private readonly swarms = new Map<LifeModel, LifeSwarm>();
  private readonly actors: readonly LifeActor[];
  private life: CityLife | undefined;
  private chosenAt: THREE.Vector3 | undefined;
  private readonly eye = new THREE.Vector3();
  private readonly frustum = new THREE.Frustum();
  private readonly matrix = new THREE.Matrix4();
  private readonly sphere = new THREE.Sphere();
  private lastMs: number | undefined;
  private clock = 0;
  private moves = false;

  constructor(parent: THREE.Object3D) {
    this.actors = Object.values(LIFE_ACTORS).map((make) => make());
    this.object.name = "life";
    this.object.visible = false;
    this.object.add(this.shadows.mesh);
    parent.add(this.object);
  }

  get seconds(): number {
    return this.clock;
  }

  get night(): number {
    return this.uniforms.uLifeNight.value;
  }

  get drawn(): LifeDrawn {
    const shown = this.object.visible
      ? [...this.swarms.values()].filter(({ count }) => count > 0)
      : [];
    const shadows = this.object.visible ? this.shadows.count : 0;
    return {
      draws: shown.length + (shadows > 0 ? 1 : 0),
      copies: shown.reduce((sum, { count }) => sum + count, 0),
      triangles: shown.reduce(
        (sum, { count, triangles }) => sum + count * triangles,
        shadows * 2,
      ),
    };
  }

  /** The noon brightening the city wears. */
  setGain(gain: number): void {
    this.material.color.setScalar(gain);
  }

  /** The unit vector to the sun; below the horizon it is night. */
  setSun(x: number, y: number, z: number): void {
    this.uniforms.uLifeSun.value.set(x, y, z);
    this.uniforms.uLifeNight.value = THREE.MathUtils.smoothstep(
      -y,
      -0.08,
      0.06,
    );
  }

  /**
   * Shows `life`, moved by `shift` (east, up, north) into the frame of now;
   * undefined shows none. The same object again moves only.
   */
  show(
    life: CityLife | undefined,
    shift?: { readonly x: number; readonly y: number; readonly up: number },
  ): void {
    if (life !== this.life) {
      this.life = life;
      this.chosenAt = undefined;
      this.moves = false;
    }
    if (shift !== undefined)
      this.object.position.set(shift.x, shift.up, -shift.y);
  }

  /**
   * Once per frame, before it is drawn; `atMs` on the frames' clock.
   * `isWanted`: whether the city's ground is there to stand on. In AR it is
   * not, and nothing invented walks over the real street.
   */
  follow(camera: THREE.Camera, atMs: number, isWanted: boolean): void {
    const step = (atMs - (this.lastMs ?? atMs)) / 1000;
    this.lastMs = atMs;
    this.object.visible = isWanted && this.life !== undefined;
    this.moves = false;
    if (!this.object.visible) return;
    this.clock += Math.min(LONGEST_STEP_S, Math.max(0, step));
    this.look(camera);
    if (
      this.chosenAt === undefined ||
      this.chosenAt.distanceTo(this.eye) > STEP_M
    ) {
      this.chosenAt = this.eye.clone();
      for (const actor of this.actors) actor.choose(this.life!, this);
    }
    for (const swarm of this.swarms.values()) swarm.clear();
    this.shadows.clear();
    for (const actor of this.actors) actor.act(this);
    for (const swarm of this.swarms.values()) swarm.flush();
    this.shadows.flush();
  }

  /** Takes the eye and the picture's edges into the frame of the life. */
  private look(camera: THREE.Camera): void {
    this.object.updateWorldMatrix(true, false);
    camera.updateWorldMatrix(true, false);
    this.eye.setFromMatrixPosition(camera.matrixWorld);
    this.object.worldToLocal(this.eye);
    this.matrix
      .copy(camera.matrixWorld)
      .invert()
      .premultiply(camera.projectionMatrix)
      .multiply(this.object.matrixWorld);
    this.frustum.setFromProjectionMatrix(this.matrix);
  }

  awayM(x: number, y: number, z: number): number {
    return Math.hypot(x - this.eye.x, y - this.eye.y, z - this.eye.z);
  }

  sees(
    x: number,
    y: number,
    z: number,
    radius: number,
    reachM: number,
  ): boolean {
    if (this.awayM(x, y, z) - radius > reachM) return false;
    this.sphere.center.set(x, y, z);
    this.sphere.radius = radius;
    return this.frustum.intersectsSphere(this.sphere);
  }

  isNear(
    x: number,
    y: number,
    z: number,
    radius: number,
    reachM: number,
  ): boolean {
    return this.awayM(x, y, z) - radius < reachM + STEP_M;
  }

  put(
    model: LifeModel,
    copy: LifeCopy,
    {
      shadow,
      isStill = false,
    }: { readonly shadow?: LifeShadow; readonly isStill?: boolean } = {},
  ): void {
    const { x, y, z } = copy;
    const { reachM, movesM } = model;
    const away = this.awayM(x, y, z);
    const seen =
      Math.min(1, (1 - away / reachM) / FADES_OVER) * (copy.seen ?? 1);
    if (!(seen > 0) || !this.sees(x, y, z, 2 * (copy.scale ?? 1), reachM))
      return;
    const drawn = seen === copy.seen ? copy : { ...copy, seen };
    if (!this.swarmOf(model).add(drawn)) return;
    if (!isStill && away < movesM) this.moves = true;
    if (shadow !== undefined) this.shadows.add(drawn, shadow);
  }

  private swarmOf(model: LifeModel): LifeSwarm {
    let swarm = this.swarms.get(model);
    if (swarm === undefined) {
      swarm = new LifeSwarm(model, this.material);
      this.swarms.set(model, swarm);
      this.object.add(swarm.mesh);
    }
    return swarm;
  }

  /** Whether something that moves was near and in the last picture. */
  wantsFrame(): boolean {
    return this.object.visible && this.moves;
  }

  dispose(): void {
    this.object.removeFromParent();
    for (const swarm of this.swarms.values()) swarm.dispose();
    this.swarms.clear();
    this.shadows.dispose();
    this.material.dispose();
    this.dark.dispose();
  }
}
