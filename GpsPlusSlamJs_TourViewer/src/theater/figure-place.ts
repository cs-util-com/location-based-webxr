/**
 * Where a figure stands and where its head is, from where the phone was. A
 * person-size figure is played from inside: it stands under the phone. A
 * small one is carried in front of the phone.
 *
 * Sidecar: `figure-place.ts.md`.
 */

import type { Pose } from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import { Quaternion, Vector3 } from "three";
import type { FigureSize } from "./head-body-map";

/** Figures below this height are carried. */
const SMALL_BELOW_M = 1;
/** How far in front of the phone a small figure stands. */
const AHEAD_M = 0.4;

const isSmall = (sizeM: number): boolean => sizeM < SMALL_BELOW_M;

/**
 * Which way a person who holds the phone like `pose` faces, on the ground,
 * one metre long. Taken from the camera or from the phone's right edge,
 * whichever lies flatter: the camera says nothing when it looks down, the
 * edge nothing when the phone is held sideways.
 */
function facing({ rotation }: Pose): Vector3 {
  const q = new Quaternion(...rotation);
  const camera = new Vector3(0, 0, -1).applyQuaternion(q).setY(0);
  const edge = new Vector3(1, 0, 0).applyQuaternion(q);
  const fromEdge = new Vector3(edge.z, 0, -edge.x);
  return (camera.length() > fromEdge.length() ? camera : fromEdge).normalize();
}

/** The point of the ground, `[x, z]`, over which a figure of `sizeM` stands
 *  when its take begins with the phone at `first`. */
export function startPoint(
  first: Pose,
  sizeM: number,
): readonly [x: number, z: number] {
  const ahead = facing(first).multiplyScalar(isSmall(sizeM) ? AHEAD_M : 0);
  return [first.position[0] + ahead.x, first.position[2] + ahead.z];
}

interface PlacedFigure {
  /** Where it stands. */
  readonly feet: Pose["position"];
  /** Its head above that point, turned as the phone. */
  readonly head: Pose;
}

/**
 * The figure of a take that begins with the phone at `first`, over a surface
 * at the height `surfaceY` below its `startPoint`. The result gives the
 * figure for each later pose of the phone.
 */
export function placeFigure(
  first: Pose,
  { sizeM, headM }: FigureSize,
  surfaceY: number,
): (phone: Pose) => PlacedFigure {
  const [startX, startZ] = startPoint(first, sizeM);
  const [firstX, firstY, firstZ] = first.position;
  return ({ position: [x, y, z], rotation }) => {
    const rise = y - firstY;
    // A person bends down; a small figure is carried down, off its bench.
    const carried = isSmall(sizeM) ? Math.min(0, rise) : 0;
    return {
      feet: [startX + x - firstX, surfaceY + carried, startZ + z - firstZ],
      head: { position: [0, headM + rise - carried, 0], rotation },
    };
  };
}
