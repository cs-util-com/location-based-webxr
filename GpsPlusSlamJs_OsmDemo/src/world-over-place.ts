/**
 * The way out to the whole Earth ends straight over the place it began at
 * (`?world`), whatever the tilt of the view down there. Seen along a slanted
 * line from thousands of km, the place would lie at the Earth's edge or behind
 * it.
 *
 * @see world-over-place.ts.md
 */
import { Quaternion, Vector3 } from "three";

import { smoothstep } from "./easing.js";

export const WORLD_OVER_PLACE = Object.freeze({
  /** Up to this distance the view keeps its own tilt. */
  fromM: 300_000,
  /** From here on the camera stands straight over the place. */
  toM: 5_000_000,
});

/** How much of the tilt is taken away, 0 to 1, by equal factors. */
export function overPlaceShare(distanceM: number): number {
  const { fromM, toM } = WORLD_OVER_PLACE;
  const way = Math.log(Math.max(1, distanceM) / fromM) / Math.log(toM / fromM);
  return smoothstep(Math.min(1, Math.max(0, way)));
}

export interface OverPlace {
  /**
   * Turns a camera around `target`, whose up is y, by the share of the tilt it
   * had on the ground. A tilt the user adds farther out stays.
   */
  turn(position: Vector3, quaternion: Quaternion, target: Vector3): void;
}

const UP = new Vector3(0, 1, 0);

export function createOverPlace(): OverPlace {
  /** The tilt the view came with, from straight down. */
  let tilt: number | undefined;
  const offset = new Vector3();
  const right = new Vector3();
  const by = new Quaternion();
  return {
    turn(position, quaternion, target) {
      offset.copy(position).sub(target);
      const share = overPlaceShare(offset.length());
      if (share === 0 || tilt === undefined) tilt = offset.angleTo(UP);
      if (share === 0) return;
      right.set(1, 0, 0).applyQuaternion(quaternion);
      by.setFromAxisAngle(right, -share * tilt);
      position.copy(target).add(offset.applyQuaternion(by));
      quaternion.premultiply(by);
    },
  };
}
