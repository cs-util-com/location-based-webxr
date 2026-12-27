/**
 * Where a stage would lie while a place for it is looked for: at the ring,
 * turned to the person, calm enough to be judged by eye.
 *
 * Sidecar: `stage-aim.ts.md`.
 */

import { MathUtils, Matrix4, Quaternion, Vector3 } from "three";

/** In the phone's own coordinates. */
interface AimedAt {
  readonly spot: Vector3;
  /** Of +z towards the person, about the upright, radians. */
  readonly yaw: number;
}

/** A point of the stage's floor, `[x, z]`, metres. */
export type FloorPoint = readonly [x: number, z: number];

interface StageAim {
  /** One frame later, with the ring at `ring`. */
  follow(ring: Vector3, person: Vector3, dt: number): AimedAt;
  /** The phone's coordinates moved by `back`; `null` where nothing was aimed
   *  at. */
  moveBy(back: Matrix4): AimedAt | null;
  /** The ring is gone: the next one is not come to from the last. */
  drop(): void;
}

/** Nearer than this the person says nothing about which way the stage looks,
 *  metres. */
const BESIDE_M = 0.05;
/** How slowly the ghosts follow, seconds. */
const CALM_S = 0.15;
/** A ring that goes further than this from one frame to the next has jumped,
 *  metres: to the side, and up or down. */
const JUMP_M = 0.15;
const STEP_M = 0.05;

const UP = new Vector3(0, 1, 0);
const ONE = new Vector3(1, 1, 1);

/** The one place where a stage is worked out: `middle` lies at `spot`, on the
 *  floor there. */
export function stageAt(
  spot: Vector3,
  yaw: number,
  [x, z]: FloorPoint = [0, 0],
): Matrix4 {
  const turn = new Quaternion().setFromAxisAngle(UP, yaw);
  return new Matrix4()
    .compose(spot, turn, ONE)
    .multiply(new Matrix4().makeTranslation(-x, 0, -z));
}

/** The turn with which +z points from `spot` to `person`; `kept` for one who
 *  stands on it. */
export function yawTo(spot: Vector3, person: Vector3, kept = 0): number {
  const [x, z] = [person.x - spot.x, person.z - spot.z];
  return Math.hypot(x, z) < BESIDE_M ? kept : Math.atan2(x, z);
}

export function createStageAim(): StageAim {
  let ring: Vector3 | null = null;
  let now: AimedAt | null = null;
  /** The last turn, also of a ring that is gone. */
  let kept = 0;
  const come = (to: AimedAt): AimedAt => {
    kept = to.yaw;
    now = to;
    return to;
  };

  return {
    follow(to, person, dt) {
      const yaw = yawTo(to, person, kept);
      const hasJumped =
        ring === null ||
        Math.hypot(to.x - ring.x, to.z - ring.z) > JUMP_M ||
        Math.abs(to.y - ring.y) > STEP_M;
      ring = to.clone();
      if (hasJumped || now === null) {
        return come({ spot: to.clone(), yaw });
      }
      const k = 1 - Math.exp(-dt / CALM_S);
      const left = MathUtils.euclideanModulo(
        yaw - now.yaw + Math.PI,
        2 * Math.PI,
      );
      return come({
        spot: now.spot.clone().lerp(to, k),
        yaw: now.yaw + k * (left - Math.PI),
      });
    },
    moveBy(back) {
      if (now === null) return null;
      const ahead = new Vector3(Math.sin(now.yaw), 0, Math.cos(now.yaw));
      ahead.transformDirection(back);
      ring?.applyMatrix4(back);
      return come({
        spot: now.spot.clone().applyMatrix4(back),
        yaw: Math.atan2(ahead.x, ahead.z),
      });
    },
    drop() {
      ring = now = null;
    },
  };
}
