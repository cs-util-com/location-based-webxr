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
import { mixPoses } from "./pose-track";
import type { Doing } from "./puppet-walk";

/** Figures below this height are carried. */
const SMALL_BELOW_M = 1;
/** How far in front of the phone a small figure stands. */
const AHEAD_M = 0.4;
/** The shortest a metre along the camera may be on the ground to say what is
 *  in front: a phone that looks down by more than 73 degrees falls below. */
const FLAT_ENOUGH = 0.3;

/** Whether a figure of this height is small: carried in front of the phone,
 *  on the surface below it. */
export const isCarried = (sizeM: number): boolean => sizeM < SMALL_BELOW_M;

/**
 * Which way a person who holds the phone like `pose` faces, on the ground,
 * one metre long. That is where the camera looks. Straight down that is
 * nowhere, and the phone's right edge says it: it points to the right of the
 * person, unless the phone is held sideways.
 */
function facing({ rotation }: Pose): Vector3 {
  const q = new Quaternion(...rotation);
  const camera = new Vector3(0, 0, -1).applyQuaternion(q).setY(0);
  const edge = new Vector3(1, 0, 0).applyQuaternion(q);
  const fromEdge = new Vector3(edge.z, 0, -edge.x);
  return (camera.length() < FLAT_ENOUGH ? fromEdge : camera).normalize();
}

/** Which way that is as a turn to the left of -z, radians. */
export function headingOf(pose: Pose): number {
  const { x, z } = facing(pose);
  return Math.atan2(-x, -z);
}

/** The point of the ground, `[x, z]`, over which a figure of `sizeM` stands
 *  when its take begins with the phone at `first`. */
export function startPoint(
  first: Pose,
  sizeM: number,
): readonly [x: number, z: number] {
  const ahead = facing(first).multiplyScalar(isCarried(sizeM) ? AHEAD_M : 0);
  return [first.position[0] + ahead.x, first.position[2] + ahead.z];
}

/** Where a figure stands during one take: fixed when the take begins and kept
 *  with it. */
export interface FigureStand {
  /** The height of the surface it stands on. */
  readonly surfaceY: number;
  /** The point of the ground below the figure as the take begins. */
  readonly startPoint: readonly [x: number, z: number];
}

/** What a figure that is led does beside its way (`puppet-walk.ts`). */
export interface Led {
  /** The height of the surface below it, also while it is in the air. Its feet
   *  may be below that while it climbs onto it. */
  readonly groundY: number;
  /** 0 upright to 1 ducked fully. */
  readonly squash: number;
  readonly doing: Doing;
}

export interface PlacedFigure {
  /** Where its feet are; those of a figure that is led may be in the air. */
  readonly feet: Pose["position"];
  /** Its head above that point, turned as the phone, for a figure of its
   *  own size. */
  readonly head: Pose;
  /** Times its own size, about its feet; 1 unless given. */
  readonly size?: number;
  /** Of a figure that is led; any other stands on the surface at its feet. */
  readonly led?: Led;
}

/**
 * The figure of a take that begins with the phone at `first` and the figure
 * on `stand`. The result gives the figure for each later pose of the phone.
 */
export function placeFigure(
  first: Pose,
  { sizeM, headM }: FigureSize,
  { surfaceY, startPoint: [startX, startZ] }: FigureStand,
): (phone: Pose) => PlacedFigure {
  const [firstX, firstY, firstZ] = first.position;
  const isSmall = isCarried(sizeM);
  const lowestY = Math.min(0, surfaceY);
  return ({ position: [x, y, z], rotation }) => {
    const rise = y - firstY;
    // A person bends down; a small figure is carried down whole, off its
    // bench and no further than the floor.
    const lowered = isSmall && rise < 0;
    const feetY = lowered ? Math.max(lowestY, surfaceY + rise) : surfaceY;
    return {
      feet: [startX + x - firstX, feetY, startZ + z - firstZ],
      head: { position: [0, headM + (lowered ? 0 : rise), 0], rotation },
    };
  };
}

/** What `figure` does, as if it were led. */
export const ledOf = ({ led, feet }: PlacedFigure): Led =>
  led ?? { groundY: feet[1], squash: 0, doing: "standing" };

/** From `a` (0) to `b` (1): what cannot be between is that of `b`. */
function mixLed(a: PlacedFigure, b: PlacedFigure, k: number): Led | null {
  if (a.led === undefined && b.led === undefined) return null;
  const [from, to] = [ledOf(a), ledOf(b)];
  return {
    groundY: from.groundY + (to.groundY - from.groundY) * k,
    squash: from.squash + (to.squash - from.squash) * k,
    doing: k > 0 ? to.doing : from.doing,
  };
}

/** From `a` (0) to `b` (1): on a straight line, turning the short way. */
export function mixPlaced(
  a: PlacedFigure,
  b: PlacedFigure,
  k: number,
): PlacedFigure {
  const feet = a.feet.map((v, i) => v + (b.feet[i]! - v) * k);
  const led = mixLed(a, b, k);
  const mixed = {
    feet: feet as [number, number, number],
    head: mixPoses(a.head, b.head, k),
    ...(led && { led }),
  };
  if (a.size === undefined && b.size === undefined) return mixed;
  const [from, to] = [Math.log(a.size ?? 1), Math.log(b.size ?? 1)];
  return { ...mixed, size: Math.exp(from + (to - from) * k) };
}
