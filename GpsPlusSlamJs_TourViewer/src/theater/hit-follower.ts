/**
 * A hit test of the phone along a ray that changes: one question at a time,
 * asked anew when the ray has become another one.
 *
 * Sidecar: `hit-follower.ts.md`.
 */

import type { registerXrFrameUpdate } from "gps-plus-slam-app-framework/ar";
import type { Vector3 } from "three";

export type FrameContext = Parameters<
  Parameters<typeof registerXrFrameUpdate>[0]
>[0];

/** What the phone is asked with in a frame. */
export type HitContext = Pick<
  FrameContext,
  "frame" | "referenceSpace" | "session"
>;

export interface Ray {
  readonly from: Vector3;
  readonly way: Vector3;
}

interface HitFollower {
  /** The first thing on `ray` in this frame; `null` while nothing is seen
   *  there or no answer came yet. A ray that has only just changed is
   *  answered for the last one. */
  frame(ray: Ray, context: HitContext): XRPose | null;
  /** Asks no more. */
  end(): void;
}

interface Source {
  readonly ray: Ray;
  readonly hits: XRHitTestSource;
}

/** Whether the phone has what a question needs. */
const canAsk = (session: FrameContext["session"]): boolean =>
  typeof XRRay !== "undefined" &&
  typeof session.requestHitTestSource === "function";

/** It throws once the session that gave it is over: then it is gone too. */
function cancel(hits: XRHitTestSource): void {
  try {
    hits.cancel();
  } catch {
    // Nothing is left to be cancelled.
  }
}

/** `spaceOf` is the space the rays are in; `isSame` whether two are close
 *  enough to be one question. */
export function createHitFollower(
  spaceOf: (context: HitContext) => XRSpace | Promise<XRSpace>,
  isSame: (a: Ray, b: Ray) => boolean,
): HitFollower {
  let source: Source | null = null;
  let isWanted = false;
  let isAsking = false;

  function adopt(next: Source | null): void {
    if (source !== null) cancel(source.hits);
    source = next;
  }

  async function ask(ray: Ray, context: HitContext): Promise<void> {
    isAsking = true;
    try {
      const { from, way } = ray;
      const offsetRay = new XRRay(
        { x: from.x, y: from.y, z: from.z, w: 1 },
        { x: way.x, y: way.y, z: way.z, w: 0 },
      );
      const space = await spaceOf(context);
      const options = { space, offsetRay };
      const hits = await context.session.requestHitTestSource?.(options);
      if (hits === undefined) return;
      if (isWanted) adopt({ ray, hits });
      else cancel(hits);
    } catch {
      // The next frame asks again. Until then the old ray does not answer for
      // the new one.
      adopt(null);
    } finally {
      isAsking = false;
    }
  }

  return {
    frame(ray, context) {
      isWanted = true;
      const isThere = source !== null && isSame(source.ray, ray);
      if (!isThere && !isAsking && canAsk(context.session)) {
        const { from, way } = ray;
        void ask({ from: from.clone(), way: way.clone() }, context);
      }
      if (source === null) return null;
      const [hit] = context.frame.getHitTestResults(source.hits);
      return hit?.getPose(context.referenceSpace) ?? null;
    },
    end() {
      isWanted = false;
      adopt(null);
    },
  };
}
