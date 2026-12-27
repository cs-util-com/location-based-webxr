/**
 * The view from above that holds a whole walk: from which way and how far
 * away a camera sees every point of it in the part of the picture that the
 * controls leave free. Pure.
 *
 * @see view-from-above.ts.md
 */

import type { Vector3 as Triple } from "gps-plus-slam-app-framework/core";
import { Box3, PerspectiveCamera, Vector3 } from "three";

import type { PathPose } from "./walk-path.js";

/** How steeply it looks down, radians. */
const ABOVE_PITCH = -0.9;

/** How far away it looks for a place, in lengths of the walk for a picture as
 *  wide as high. A straight walk needs about 1.3 at most; the rest is for a very flat or a
 *  very narrow window. */
const LENGTHS_AWAY = 20;

export interface Picture {
  /** The upright angle of view, degrees. */
  readonly fov: number;
  /** Width by height. */
  readonly aspect: number;
  /** Below this height the controls are, -1 at the lower edge to 1. */
  readonly floor: number;
}

export interface ViewFromAbove {
  readonly pose: PathPose;
  /** How far a camera must see so that nothing of the walk is cut off, from
   *  there and on the way up, metres. */
  readonly seesM: number;
}

export function viewFromAbove(
  points: readonly Triple[],
  { fov, aspect, floor }: Picture,
): ViewFromAbove {
  const low = points.map((p) => new Vector3(...p));
  const [first, last] = [low[0], low.at(-1)];
  if (first === undefined || last === undefined) {
    const pose: PathPose = {
      position: [0, 20, 0],
      yaw: 0,
      pitch: ABOVE_PITCH,
    };
    return { pose, seesM: 0 };
  }
  // A tall screen has the walk going up it, a wide one from left to
  // right, the way the line at the bottom has it.
  const wide = aspect > 1.2;
  const yaw =
    Math.atan2(first.x - last.x, first.z - last.z) + (wide ? Math.PI / 2 : 0);
  const box = new Box3().setFromPoints(low);
  const centre = box.getCenter(new Vector3());
  const lengthM = box.getSize(new Vector3()).length();
  const most = Math.max(100, (lengthM * LENGTHS_AWAY) / Math.min(1, aspect));
  const eye = new PerspectiveCamera(fov, aspect, 0.05, 2 * most);
  eye.rotation.set(ABOVE_PITCH, yaw, 0, "YXZ");
  const back = new Vector3(0, 0, 1).applyEuler(eye.rotation);
  const up = new Vector3(0, 1, 0).applyEuler(eye.rotation);
  const fits = (p: Vector3): boolean => {
    const v = p.clone().project(eye);
    return Math.abs(v.x) < 0.8 && v.y > floor && v.y < 0.72 && v.z < 1;
  };
  const view = (): ViewFromAbove => ({
    pose: { position: eye.position.toArray(), yaw, pitch: ABOVE_PITCH },
    seesM: eye.position.distanceTo(centre) + lengthM,
  });
  for (let far = 6; far < most; far *= 1.06) {
    for (const lift of [0.12, 0.2, 0.28, 0.05]) {
      eye.position
        .copy(centre)
        .addScaledVector(back, far)
        .addScaledVector(up, -lift * far * 0.6);
      eye.updateMatrixWorld();
      if (low.every(fits)) return view();
    }
  }
  return view();
}
