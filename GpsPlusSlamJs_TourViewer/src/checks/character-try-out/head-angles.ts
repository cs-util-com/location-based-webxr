/**
 * How far a finger or the phone turns the figure's head. Plain numbers in and
 * out: the page draws them, and the figure's own code says what they look
 * like.
 *
 * Sidecar: `head-angles.ts.md`.
 */

import type { Pose } from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import { Euler, MathUtils, Quaternion, Vector3 } from "three";
import { easeAngle, wrapAngle } from "../../angle-easing";
import { headingOf } from "../../theater/figure-place";
import { turnsOf } from "../../theater/quiet-stretches";

/** Radians, against the figure as it stands and turned as a phone is:
 *  to its own left, up, and with its right side up. For who stands in front
 *  of it that is to the right, up, and clockwise. */
export interface HeadAngles {
  readonly yaw: number;
  readonly pitch: number;
  readonly roll: number;
}

export const REST: HeadAngles = Object.freeze({ yaw: 0, pitch: 0, roll: 0 });

const { clamp, degToRad } = MathUtils;

/** What a neck does, and what the picture bears without looking broken. */
export const LIMITS = Object.freeze({
  /** For a drag on the head. The whole figure turns all the way round. */
  headYaw: degToRad(75),
  pitch: degToRad(35),
  roll: degToRad(30),
});

export type FigurePart = "head" | "body";

/** What a drag as long as the figure is tall would turn. */
const PER_SPAN: Readonly<
  Record<FigurePart, { readonly yaw: number; readonly pitch: number }>
> = {
  head: { yaw: degToRad(300), pitch: degToRad(180) },
  body: { yaw: degToRad(400), pitch: 0 },
};

const within = (value: number, most: number): number =>
  clamp(value, -most, most);

/** The angles after a finger that landed on `part`, the figure at `from`,
 *  went by `by` px. `spanPx` is the figure's height on the screen. */
export function dragged(
  part: FigurePart,
  from: HeadAngles,
  by: { readonly x: number; readonly y: number },
  spanPx: number,
): HeadAngles {
  const span = Math.max(1, spanPx);
  const rate = PER_SPAN[part];
  return {
    yaw: within(
      from.yaw + (by.x / span) * rate.yaw,
      part === "head" ? LIMITS.headYaw : Math.PI,
    ),
    pitch: within(from.pitch - (by.y / span) * rate.pitch, LIMITS.pitch),
    roll: from.roll,
  };
}

/** The angles after two fingers turned by `turn` radians, clockwise on the
 *  screen. */
export const twisted = (from: HeadAngles, turn: number): HeadAngles => ({
  ...from,
  roll: within(from.roll + turn, LIMITS.roll),
});

/** What the browser tells of the phone, degrees. */
type PhoneAngles = Pick<DeviceOrientationEvent, "alpha" | "beta" | "gamma">;

/** From lying on its back to looking out of its back camera. */
const OUT_OF_THE_BACK = new Quaternion(-Math.SQRT1_2, 0, 0, Math.SQRT1_2);
const VIEW_AXIS = new Vector3(0, 0, 1);
const UP = new Vector3(0, 1, 0);

/** The phone's camera in the room, as AR gives it, for a screen that is
 *  turned by `screenDeg`; `null` where the phone has no sensor. */
export function phoneRotation(
  { alpha, beta, gamma }: PhoneAngles,
  screenDeg: number,
): Pose["rotation"] | null {
  const [a, b, c] = [alpha ?? NaN, beta ?? NaN, gamma ?? NaN].map(degToRad);
  if (![a, b, c].every(Number.isFinite)) return null;
  const q = new Quaternion()
    .setFromEuler(new Euler(b, a, -c!, "YXZ"))
    .multiply(OUT_OF_THE_BACK)
    .multiply(
      new Quaternion().setFromAxisAngle(VIEW_AXIS, -degToRad(screenDeg)),
    );
  return [q.x, q.y, q.z, q.w];
}

/**
 * How the phone turned from `zero` to `now`, about the axes of a person who
 * held it like `zero`: up, to the right, and ahead. However far it was tipped
 * back at first, a turn on the spot is a turn of the head and nothing else.
 */
export function phoneTurn(
  zero: Pose["rotation"],
  now: Pose["rotation"],
): HeadAngles {
  const heading = new Quaternion().setFromAxisAngle(
    UP,
    headingOf({ position: [0, 0, 0], rotation: zero }),
  );
  const q = heading
    .clone()
    .invert()
    .multiply(new Quaternion(...now))
    .multiply(new Quaternion(...zero).invert())
    .multiply(heading);
  const { yaw, pitch, roll } = turnsOf([q.x, q.y, q.z, q.w]);
  return {
    yaw,
    pitch: within(pitch, LIMITS.pitch),
    roll: within(roll, LIMITS.roll),
  };
}

/** `from` on its way to `to` after `dt` seconds, half of the way each
 *  `halfLifeS`. */
export function eased(
  from: HeadAngles,
  to: HeadAngles,
  dt: number,
  halfLifeS: number,
): HeadAngles {
  const k = 1 - 2 ** (-Math.max(0, dt) / halfLifeS);
  return {
    yaw: wrapAngle(easeAngle(from.yaw, to.yaw, k)),
    pitch: from.pitch + (to.pitch - from.pitch) * k,
    roll: from.roll + (to.roll - from.roll) * k,
  };
}
