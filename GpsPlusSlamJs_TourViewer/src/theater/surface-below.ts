/**
 * How high the surface below a point is: a hit test of the phone that looks
 * straight down from there and follows the point.
 *
 * Sidecar: `surface-below.ts.md`.
 */

import type { registerXrFrameUpdate } from "gps-plus-slam-app-framework/ar";
import type { Vector3 } from "three";

type FrameContext = Parameters<Parameters<typeof registerXrFrameUpdate>[0]>[0];

interface SurfaceBelow {
  /** Every frame of AR. */
  frame(
    context: Pick<
      FrameContext,
      "frame" | "referenceSpace" | "session" | "elapsed"
    >,
  ): void;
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

/** Whether the phone has what the question needs. */
const canLookDown = (session: FrameContext["session"]): boolean =>
  typeof XRRay !== "undefined" &&
  typeof session.requestHitTestSource === "function";

interface Source {
  readonly at: Vector3;
  readonly hits: XRHitTestSource;
}

/** It throws once the session that gave it is over: then it is gone too. */
function cancel(hits: XRHitTestSource): void {
  try {
    hits.cancel();
  } catch {
    // Nothing is left to be cancelled.
  }
}

/** `holdS`: how long a height counts after the last frame that saw it. */
export function createSurfaceBelow(holdS = HOLD_S): SurfaceBelow {
  let wanted: Vector3 | null = null;
  let source: Source | null = null;
  let seen: { readonly y: number; readonly atS: number } | null = null;
  /** The last frame, on the phone's clock. */
  let nowS = 0;
  /** One question at a time. */
  let isAsking = false;

  function adopt(next: Source | null): void {
    if (source !== null) cancel(source.hits);
    source = next;
  }

  async function ask(
    at: Vector3,
    {
      session,
      referenceSpace,
    }: Pick<FrameContext, "session" | "referenceSpace">,
  ): Promise<void> {
    isAsking = true;
    try {
      const offsetRay = new XRRay(
        { x: at.x, y: at.y, z: at.z, w: 1 },
        { x: 0, y: -1, z: 0, w: 0 },
      );
      const options = { space: referenceSpace, offsetRay };
      const hits = await session.requestHitTestSource?.(options);
      if (hits === undefined) return;
      if (wanted === null) cancel(hits);
      else adopt({ at, hits });
    } catch {
      // The next frame asks again. Until then the old place does not answer
      // for the new one.
      adopt(null);
    } finally {
      isAsking = false;
    }
  }

  return {
    frame(context) {
      if (wanted === null) return;
      nowS = context.elapsed;
      const isThere =
        source !== null && source.at.distanceTo(wanted) < SAME_PLACE_M;
      if (!isThere && !isAsking && canLookDown(context.session)) {
        void ask(wanted, context);
      }
      if (source === null) return;
      const [hit] = context.frame.getHitTestResults(source.hits);
      const pose = hit?.getPose(context.referenceSpace);
      if (pose) seen = { y: pose.transform.position.y, atS: nowS };
    },
    heightAt(point) {
      wanted = point?.clone() ?? null;
      if (wanted === null) {
        adopt(null);
        seen = null;
      }
      return seen !== null && nowS - seen.atS <= holdS ? seen.y : null;
    },
  };
}
