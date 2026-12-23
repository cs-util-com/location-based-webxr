// How a recorded head moves a figure's body and head: the mapping behind the
// four sliders, shared so that the variants differ in how they draw a pose
// and not in how they read it. Metres, seconds, radians.
import { Euler } from "three";

/** The slider values at the start; each comes from a single source, so none
 *  is settled. */
export const DEFAULT_PARAMS = Object.freeze({
  /** How far the head turns before the body follows, degrees, for a person. */
  deadZoneDeg: 0,
  /** The fastest the body turns towards the head, rad/s. */
  followRate: 3,
  /** The body's part of the head's pitch and roll, 0 to 1. */
  bodyShare: 1 / 3,
  /** The head's lag behind the body's vertical bob, half-life in seconds. */
  bobHalfLife: 0.1,
});

/** How softly the body's turn starts and stops: a spring's half-life. */
export const TURN_HALF_LIFE_S = 0.08;

const PERSON_M = 1.7;
/** A rise up to this part of the height stretches the figure; more lifts it. */
const STRETCH_PART = 0.03;
/** The head never lags further than this part of the height: it would sink
 *  into the shoulders. */
const LAG_PART = 0.04;
/** Where (1 + x) e^-x is one half: a critically damped spring's half-life. */
const HALF_LIFE_X = 1.67835;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** The dead zone a figure `size` metres high really has, degrees: below a
 *  person's height it shrinks with the figure. */
export function deadZoneInEffect(deadZoneDeg, size) {
  return deadZoneDeg * Math.min(1, size / PERSON_M);
}

/** One exact step of a critically damped spring; `s` is `{ x, v }`. */
function stepSpring(s, target, rate, dt) {
  const d = s.x - target;
  const k = s.v + rate * d;
  const e = Math.exp(-rate * dt);
  s.x = target + (d + k * dt) * e;
  s.v = (s.v - rate * k * dt) * e;
}

/**
 * Turns `s` (`{ x, v }`) after a target that went from `from` to `to` in
 * `dt`: a critically damped spring on the target's place AND speed, so it does
 * not trail a steady turn, whose own speed never passes `cap`. Short inner
 * steps keep it independent of the frame rate.
 */
function followTurn(s, from, to, cap, dt) {
  const rate = HALF_LIFE_X / TURN_HALF_LIFE_S;
  const n = Math.ceil(dt * 960);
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
 * @param {{ size: number, headY: number }} figure its height, and the height
 *   of its head's centre at rest
 * @returns {{ update(headPose, dt, params): object }} `update` gives
 *   - `bodyYaw`, `bodyPitch`, `bodyRoll`: the whole figure, about its feet;
 *   - `headYaw`, `headPitch`, `headRoll`: the head, against the stage;
 *   - `neckYaw`: the head's yaw against the body, within half a turn;
 *   - `bob`: stretch (+) or squash (-) of the figure, metres;
 *   - `lift`: the feet's height above the ground, metres;
 *   - `headLag`: the head's height against where the body carries it, metres.
 */
export function createPoseMapper({ size, headY }) {
  const euler = new Euler();
  let headYaw = null;
  let bodyTarget = 0;
  const body = { x: 0, v: 0 };
  const lagged = { x: 0, v: 0 };
  return {
    update(headPose, dt, params) {
      euler.setFromQuaternion(headPose.quaternion, "YXZ");
      const rise = headPose.position.y - headY;
      if (headYaw === null) {
        headYaw = bodyTarget = body.x = euler.y;
        lagged.x = rise;
      }
      headYaw += wrap(euler.y - headYaw);

      const zone = deadZoneInEffect(params.deadZoneDeg, size) * (Math.PI / 180);
      const from = bodyTarget;
      bodyTarget = clamp(bodyTarget, headYaw - zone, headYaw + zone);
      if (dt > 0) followTurn(body, from, bodyTarget, params.followRate, dt);

      if (params.bobHalfLife > 0) {
        stepSpring(lagged, rise, HALF_LIFE_X / params.bobHalfLife, dt);
      } else {
        lagged.x = rise;
        lagged.v = 0;
      }
      const lift = Math.max(0, rise - STRETCH_PART * size);
      return {
        bodyYaw: body.x,
        bodyPitch: params.bodyShare * euler.x,
        bodyRoll: params.bodyShare * euler.z,
        headYaw,
        headPitch: euler.x,
        headRoll: euler.z,
        neckYaw: wrap(headYaw - body.x),
        bob: rise - lift,
        lift,
        headLag: clamp(lagged.x - rise, -LAG_PART * size, LAG_PART * size),
      };
    },
  };
}
