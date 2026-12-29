/**
 * From the figure's state to how the theater draws it.
 *
 * Sidecar: `puppet-pose.ts.md`.
 */

import { Euler, Quaternion } from "three";
import type { PlacedFigure } from "../../theater/figure-place";
import type { FigureSize } from "../../theater/head-body-map";
import { DUCK_LEAN, DUCK_PART } from "../../theater/led-figure";
import type { PuppetState } from "../../theater/puppet-walk";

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
