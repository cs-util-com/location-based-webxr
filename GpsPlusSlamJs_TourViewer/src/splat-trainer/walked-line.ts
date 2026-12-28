/**
 * The walked line of a recording: where its camera went and looked, about
 * a point per metre, in unbroken pieces between the tracking jumps. It is
 * saved with the splats, which look right only from near it. Pure.
 *
 * @see walked-line.ts.md
 */

import { rotateVectorByQuaternion } from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import type { Quaternion } from "gps-plus-slam-app-framework/core";

import type { WalkedLine } from "../splat-view/splat-package-format.js";
import { toHundredth } from "./splat-math.js";
import {
  jumpSegments,
  type WalkFrame,
} from "gps-plus-slam-app-framework/ar/walk-windows";
import { walkedDistances } from "./window-plan.js";

interface LineCapture extends WalkFrame {
  readonly rotation: Quaternion;
}

/** A photo is a point when this far (m) was walked since the last point. */
const SPACING_M = 1;

/**
 * The line through `captures`, whose points are photos of the walk: the
 * first and the last of every piece, and between them one as soon as
 * {@link SPACING_M} is walked. `jumpSpeedMPerS` is the planner's, so the
 * line breaks where the stretches do.
 */
export function walkedLine(
  captures: readonly LineCapture[],
  jumpSpeedMPerS: number,
): WalkedLine {
  const metres = walkedDistances(captures);
  return jumpSegments(captures, jumpSpeedMPerS).map((piece) => {
    const last = piece.at(-1);
    let keptAt = -Infinity;
    return piece.flatMap((i) => {
      const capture = captures[i];
      const atM = metres[i];
      if (capture === undefined || atM === undefined) return [];
      if (i !== last && atM - keptAt < SPACING_M) return [];
      keptAt = atM;
      return [
        {
          atM: toHundredth(atM),
          position: rounded(capture.position),
          // A WebXR camera looks along its own -z.
          look: rounded(
            rotateVectorByQuaternion(unit(capture.rotation), [0, 0, -1]),
          ),
        },
      ];
    });
  });
}

/** Of length 1, as the rotation below takes it; the recording's may be off.
 *  One of length 0 stays, and turns nothing. */
const unit = ([x, y, z, w]: Quaternion): Quaternion => {
  const length = Math.hypot(x, y, z, w) || 1;
  return [x / length, y / length, z / length, w / length];
};

const rounded = ([x, y, z]: readonly [number, number, number]) =>
  [toHundredth(x), toHundredth(y), toHundredth(z)] as const;
