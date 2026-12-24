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
    context: Pick<FrameContext, "frame" | "referenceSpace" | "session">,
  ): void;
  /** The height of the first surface below `point`, both in the phone's own
   *  coordinates, as the last frame saw it; `null` while none is known. The
   *  answer comes some frames after the first question, so this is asked in
   *  every frame that may need it. `null` ends the questions. */
  heightAt(point: Vector3 | null): number | null;
}

/** A point that moved less than this is still the same place, metres: less
 *  than half the width of a small figure. */
const SAME_PLACE_M = 0.04;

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

export function createSurfaceBelow(): SurfaceBelow {
  let wanted: Vector3 | null = null;
  let source: Source | null = null;
  let height: number | null = null;
  /** One question at a time. A phone that refused one is not asked again
   *  before the next figure. */
  let isAsking = false;
  let isRefused = false;

  function adopt(next: Source | null): void {
    if (source !== null) cancel(source.hits);
    source = next;
    if (next === null) height = null;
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
      if (hits === undefined) isRefused = true;
      else if (wanted === null) cancel(hits);
      else adopt({ at, hits });
    } catch {
      isRefused = true;
    } finally {
      isAsking = false;
    }
  }

  return {
    frame(context) {
      if (wanted === null) return;
      const isThere =
        source !== null && source.at.distanceTo(wanted) < SAME_PLACE_M;
      if (!isThere && !isAsking && !isRefused) void ask(wanted, context);
      if (source === null) return;
      const [hit] = context.frame.getHitTestResults(source.hits);
      height =
        hit?.getPose(context.referenceSpace)?.transform.position.y ?? null;
    },
    heightAt(point) {
      wanted = point?.clone() ?? null;
      if (wanted === null) {
        adopt(null);
        isRefused = false;
      }
      return height;
    },
  };
}
