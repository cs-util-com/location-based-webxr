/**
 * The room as far as it is known around the hand that leads a figure: the
 * mesh where it has something, else the surface that is seen below the hand,
 * else the floor of the stage.
 *
 * Sidecar: `room-around.ts.md`.
 */

import type { Point, Room } from "./room-mesh";

/** What a figure stands on: the mesh, the surface that the phone's hit test
 *  saw below the hand, or the floor for want of both. */
export type Ground = "mesh" | "hit" | "floor";

export interface RoomAround extends Room {
  /** Of what `topAt` tells; `null` where it tells of nothing. */
  groundAt(x: number, z: number, reachY: number): Ground | null;
}

interface Known {
  readonly mesh: Room | null;
  /** The height of the surface below the hand; `null` while none is seen. */
  readonly belowY: number | null;
  readonly hand: Point;
}

/** The surface below the hand reaches so far around it, metres: further than
 *  a figure that follows is behind. */
const BELOW_M = 0.3;
/** A mesh so far above the hand is another matter: a lamp, the ceiling. The
 *  walk lifts nobody further than this. */
const OVER_M = 0.8;

/** All in the coordinates of the stage, whose floor is at 0. `belowM`: how far
 *  the surface below the hand reaches around it. */
export function roomAround(
  { mesh, belowY, hand }: Known,
  belowM = BELOW_M,
): RoomAround {
  const [handX, handY, handZ] = hand;

  function find(
    x: number,
    z: number,
    reachY: number,
  ): { readonly y: number; readonly on: Ground } | null {
    if (mesh !== null && mesh.topAt(x, z, handY + OVER_M) !== null) {
      // Also when it has nothing within reach: whoever is below a table must
      // not find another floor there, and whoever is in a chair gets out.
      const y = mesh.topAt(x, z, reachY);
      return y === null ? null : { y, on: "mesh" };
    }
    const isBelow = Math.hypot(x - handX, z - handZ) <= belowM;
    if (belowY !== null && isBelow && belowY <= reachY) {
      return { y: belowY, on: "hit" };
    }
    return reachY >= 0 ? { y: 0, on: "floor" } : null;
  }

  return {
    topAt: (...at) => find(...at)?.y ?? null,
    groundAt: (...at) => find(...at)?.on ?? null,
    // Only the mesh has sides.
    insideTop: (...at) => mesh?.insideTop(...at) ?? null,
    firstAbove: (...at) => mesh?.firstAbove(...at) ?? null,
    wallBetween: (...at) => mesh?.wallBetween(...at) ?? null,
    hasCeiling: (...at) => mesh?.hasCeiling(...at) ?? false,
  };
}
