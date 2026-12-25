/**
 * How high the surface below a point is: a hit test of the phone that looks
 * straight down from there and follows the point.
 *
 * Sidecar: `surface-below.ts.md`.
 */

import { Vector3 } from "three";
import {
  createHitFollower,
  type FrameContext,
  type HitContext,
} from "./hit-follower";

interface SurfaceBelow {
  /** Every frame of AR. */
  frame(context: HitContext & Pick<FrameContext, "elapsed">): void;
  /** The height of the first surface below `point`, both in the phone's own
   *  coordinates, as it was seen last; `null` when that is too long ago or
   *  never was. The answer comes some frames after the first question, so this
   *  is asked in every frame that may need it. `null` ends the questions. */
  heightAt(point: Vector3 | null): number | null;
}

/** A point that moved less than this is still the same place, metres: less
 *  than half the width of a small figure. */
const SAME_PLACE_M = 0.04;

/** A phone looks anew in every frame and misses one now and then, seconds. */
const HOLD_S = 0.5;

const DOWN = new Vector3(0, -1, 0);

/** `holdS`: how long a height counts after the last frame that saw it. */
export function createSurfaceBelow(holdS = HOLD_S): SurfaceBelow {
  const follower = createHitFollower(
    ({ referenceSpace }) => referenceSpace,
    (a, b) => a.from.distanceTo(b.from) < SAME_PLACE_M,
  );
  let wanted: Vector3 | null = null;
  let seen: { readonly y: number; readonly atS: number } | null = null;
  /** The last frame, on the phone's clock. */
  let nowS = 0;

  return {
    frame(context) {
      if (wanted === null) return;
      nowS = context.elapsed;
      const hit = follower.frame({ from: wanted, way: DOWN }, context);
      if (hit !== null) seen = { y: hit.transform.position.y, atS: nowS };
    },
    heightAt(point) {
      wanted = point?.clone() ?? null;
      if (wanted === null) {
        follower.end();
        seen = null;
      }
      return seen !== null && nowS - seen.atS <= holdS ? seen.y : null;
    },
  };
}
