/**
 * How a recorded head moves a figure's body and head: which way the body
 * turns and how fast it follows, how much of a nod it takes over, what of
 * the head's height stretches the figure and what lifts it off the ground.
 * Metres, seconds, radians.
 *
 * Sidecar: `head-body-map.ts.md`.
 */

import type { Pose } from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import { Euler, MathUtils, Quaternion } from "three";
import { wrapAngle } from "../angle-easing";

export interface FigureSize {
  /** The figure's height. */
  readonly sizeM: number;
  /** The height of its head's centre at rest. */
  readonly headM: number;
}

interface Mapping {
  /** How far the head turns before the body follows, for a person. */
  readonly deadZoneDeg: number;
  /** The fastest the body turns towards the head, radians a second. */
  readonly followRate: number;
  /** The body's part of the head's pitch and roll, 0 to 1. */
  readonly bodyShare: number;
  /** The head's lag behind the body's vertical bob, as a half-life. */
  readonly bobHalfLifeS: number;
}

/** The start values of the prototype pages; not measured. */
export const DEFAULT_MAPPING: Mapping = Object.freeze({
  deadZoneDeg: 0,
  followRate: 3,
  bodyShare: 1 / 3,
  bobHalfLifeS: 0.1,
});

interface FigureChannels {
  /** The whole figure, about its feet. */
  readonly bodyYaw: number;
  readonly bodyPitch: number;
  readonly bodyRoll: number;
  /** The head, against the stage. `headYaw` counts on past half a turn. */
  readonly headYaw: number;
  readonly headPitch: number;
  readonly headRoll: number;
  /** The head's yaw against the body, within half a turn. */
  readonly neckYaw: number;
  /** How far the figure is stretched (+) or squashed (-). */
  readonly bob: number;
  /** The feet's height above the ground. */
  readonly lift: number;
  /** The head's height against where the body carries it. */
  readonly headLag: number;
}

/** How softly the body's turn starts and stops: a spring's half-life. */
const TURN_HALF_LIFE_S = 0.08;
const PERSON_M = 1.7;
/** A rise up to this part of the height stretches the figure; more lifts it. */
const STRETCH_PART = 0.03;
/** The head never lags further than this part of the height: it would sink
 *  into the shoulders. */
const LAG_PART = 0.04;
/** Where (1 + x) e^-x is one half: a critically damped spring's half-life. */
const HALF_LIFE_X = 1.67835;
/** Inner steps a second, so that the frame rate does not change the turn. */
const TURN_STEPS_HZ = 960;

const { clamp, degToRad } = MathUtils;

interface Spring {
  x: number;
  v: number;
}

/** One exact step of a critically damped spring. */
function stepSpring(s: Spring, target: number, rate: number, dt: number): void {
  const d = s.x - target;
  const k = s.v + rate * d;
  const e = Math.exp(-rate * dt);
  s.x = target + (d + k * dt) * e;
  s.v = (s.v - rate * k * dt) * e;
}

/**
 * Turns `s` after a target that went from `from` to `to` in `dt`: a
 * critically damped spring on the target's place AND speed, so it does not
 * trail a steady turn, whose own speed never passes `cap`.
 */
function followTurn(
  s: Spring,
  from: number,
  to: number,
  cap: number,
  dt: number,
): void {
  const rate = HALF_LIFE_X / TURN_HALF_LIFE_S;
  const n = Math.ceil(dt * TURN_STEPS_HZ);
  const h = dt / n;
  const soften = 1 - Math.exp(-2 * rate * h);
  for (let i = 0; i < n; i++) {
    const target = from + ((to - from) * i) / n;
    const wanted = (rate / 2) * (target - s.x) + (to - from) / dt;
    s.v += (clamp(wanted, -cap, cap) - s.v) * soften;
    s.x += s.v * h;
  }
}

/**
 * The mapping of one figure through one stretch of time. The result takes
 * the head's pose above the figure's feet and the seconds since the last
 * call; the first call puts the figure at rest there.
 */
export function createHeadBodyMap({
  sizeM,
  headM,
}: FigureSize): (head: Pose, dt: number, mapping?: Mapping) => FigureChannels {
  let headYaw: number | null = null;
  let bodyTarget = 0;
  const body: Spring = { x: 0, v: 0 };
  const lagged: Spring = { x: 0, v: 0 };

  return (head, dt, mapping = DEFAULT_MAPPING) => {
    const turned = new Euler().setFromQuaternion(
      new Quaternion(...head.rotation),
      "YXZ",
    );
    const rise = head.position[1] - headM;
    if (headYaw === null) {
      headYaw = bodyTarget = body.x = turned.y;
      lagged.x = rise;
    }
    headYaw += wrapAngle(turned.y - headYaw);

    // A small figure that turned only its head would be too small to read.
    const zone = degToRad(mapping.deadZoneDeg * Math.min(1, sizeM / PERSON_M));
    const from = bodyTarget;
    bodyTarget = clamp(bodyTarget, headYaw - zone, headYaw + zone);
    if (dt > 0) followTurn(body, from, bodyTarget, mapping.followRate, dt);

    if (mapping.bobHalfLifeS <= 0) {
      lagged.x = rise;
      lagged.v = 0;
    } else if (dt > 0) {
      stepSpring(lagged, rise, HALF_LIFE_X / mapping.bobHalfLifeS, dt);
    }
    const lift = Math.max(0, rise - STRETCH_PART * sizeM);
    return {
      bodyYaw: body.x,
      bodyPitch: mapping.bodyShare * turned.x,
      bodyRoll: mapping.bodyShare * turned.z,
      headYaw,
      headPitch: turned.x,
      headRoll: turned.z,
      neckYaw: wrapAngle(headYaw - body.x),
      bob: rise - lift,
      lift,
      headLag: clamp(lagged.x - rise, -LAG_PART * sizeM, LAG_PART * sizeM),
    };
  };
}
