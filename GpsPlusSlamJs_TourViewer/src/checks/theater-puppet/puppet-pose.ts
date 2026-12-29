/**
 * From the phone to the hand that leads the figure, and from the figure's
 * state to how the theater draws it.
 *
 * Sidecar: `puppet-pose.ts.md`.
 */

import type { Pose } from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import { Euler, Quaternion, Vector3 } from "three";
import { headingOf, type PlacedFigure } from "../../theater/figure-place";
import type { FigureSize } from "../../theater/head-body-map";
import { DUCK_LEAN, DUCK_PART } from "../../theater/led-figure";
import type { Hand, PuppetState } from "../../theater/puppet-walk";

/** The hand is in the middle of what the phone sees, `aheadM` away. */
export function handOf(phone: Pose, aheadM: number): Hand {
  const ahead = new Vector3(0, 0, -aheadM).applyQuaternion(
    new Quaternion(...phone.rotation),
  );
  const [x, y, z] = phone.position;
  return {
    at: [x + ahead.x, y + ahead.y, z + ahead.z],
    yaw: headingOf(phone),
  };
}

/** The figure stands on the ground below it and is lifted from there, so
 *  that its shadow stays on the ground. */
export function placedOf(
  { feet: [x, y, z], groundY, yaw, squash }: PuppetState,
  { headM }: FigureSize,
): PlacedFigure {
  const floorY = groundY === null ? y : Math.min(y, groundY);
  const {
    x: qx,
    y: qy,
    z: qz,
    w,
  } = new Quaternion().setFromEuler(
    new Euler(-DUCK_LEAN * squash, yaw, 0, "YXZ"),
  );
  return {
    feet: [x, floorY, z],
    head: {
      position: [0, headM + (y - floorY) - DUCK_PART * squash * headM, 0],
      rotation: [qx, qy, qz, w],
    },
  };
}
