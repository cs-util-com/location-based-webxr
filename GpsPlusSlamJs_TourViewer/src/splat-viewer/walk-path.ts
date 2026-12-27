/**
 * The camera's way along the walked line: where it stands at a metre of the
 * walk, which way it looks, and how fast a walk goes there. The hand's shake
 * is averaged away over about a metre; nothing is averaged, or guessed,
 * across the gap between two pieces. Pure.
 *
 * @see walk-path.ts.md
 */

import type { Vector3 } from "gps-plus-slam-app-framework/core";
import { MathUtils } from "three";

import type { WalkedLine } from "../splat-view/splat-package-format.js";

const { clamp } = MathUtils;

type Piece = WalkedLine[number];

/** A stretch of walked metres. */
export interface Span {
  readonly fromM: number;
  readonly toM: number;
}

export interface WalkPath {
  readonly pieces: readonly (Span & { readonly points: Piece })[];
}

export interface PathPose {
  readonly position: Vector3;
  /** Radians about y, 0 looking along -z, positive to the left. */
  readonly yaw: number;
  /** Radians, positive upwards, never straight up or down. */
  readonly pitch: number;
}

/** How much of the walk one view is an average of: the standard deviation
 *  of the weights, metres. */
const SMOOTHING_M = 0.8;
/** Weights beyond this many standard deviations count for nothing. */
const REACH = 2.5;
/** Places averaged on each side. */
const SIDE_SAMPLES = 10;

/** m/s: a slow walk. */
const PACE = 1.2;
const SLOWEST = 0.35;
/** The walk slows down so that the view turns no faster than this, rad/s
 *  (about 20 degrees), until it is at its slowest. */
const TURN_RATE = 0.35;

/** A look nearer to straight up or down than this has no direction of the
 *  compass: the share of it that is level. */
const LEVEL_SHARE = 0.1;
const STEEPEST = 1.45;

/** The line as a way for the camera, or null when it leads nowhere: no
 *  point, or pieces that claim the same metres. */
export function walkPath(line: WalkedLine): WalkPath | null {
  const pieces = line.flatMap((points) => {
    const [first, last] = [points[0], points.at(-1)];
    return first === undefined || last === undefined
      ? []
      : [{ fromM: first.atM, toM: last.atM, points }];
  });
  const inOrder = pieces.every(
    ({ fromM }, i) => fromM >= (pieces[i - 1]?.toM ?? 0),
  );
  return pieces.length > 0 && inOrder ? { pieces } : null;
}

/** The piece at `atM`, or the one with the nearest end. Where one ends and
 *  the next one starts it is the next one. */
function pieceAt(path: WalkPath, atM: number): WalkPath["pieces"][number] {
  const off = (p: Span): number => Math.max(p.fromM - atM, atM - p.toM, 0);
  return path.pieces.reduce((best, p) => (off(p) <= off(best) ? p : best));
}

const mix = (
  a: readonly [number, number, number],
  b: readonly [number, number, number],
  t: number,
): Vector3 => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

/** The recorded place and look at `atM`, in a straight line between the two
 *  points round it. */
function recordedAt(points: Piece, atM: number) {
  let [low, high] = [0, points.length - 1];
  while (high - low > 1) {
    const middle = (low + high) >> 1;
    if ((points[middle]?.atM ?? 0) <= atM) low = middle;
    else high = middle;
  }
  const [a, b] = [points[low], points[high]];
  if (a === undefined || b === undefined) throw new RangeError("no points");
  // Both at one metre: the later photo, where a person who turned on the spot
  // looked last.
  const t = b.atM > a.atM ? clamp((atM - a.atM) / (b.atM - a.atM), 0, 1) : 1;
  return {
    position: mix(a.position, b.position, t),
    look: mix(a.look, b.look, t),
  };
}

/** Radians about y of a level direction, 0 along -z. */
const yawOf = ([x, , z]: Vector3): number => Math.atan2(-x, -z);
const levelShare = (look: Vector3): number =>
  Math.hypot(look[0], look[2]) / (Math.hypot(...look) || 1);

/** The compass direction of the nearest point before `atM`, else after it,
 *  that has one; along -z when none has. */
function lastYaw(points: Piece, atM: number): number {
  const clear = points.filter((p) => levelShare(p.look) >= LEVEL_SHARE);
  const point = clear.filter((p) => p.atM <= atM).at(-1) ?? clear[0];
  return point === undefined ? 0 : yawOf(point.look);
}

/** Where the camera stands at `atM` and where it looks. A metre in no piece
 *  gives the nearest end. */
export function poseAt(path: WalkPath, atM: number): PathPose {
  const { fromM, toM, points } = pieceAt(path, atM);
  const m = clamp(atM, fromM, toM);
  // The window shrinks towards both ends, so that they stay in place, and
  // is always cut into as many parts, so that no part comes or goes.
  const reach = Math.min(REACH * SMOOTHING_M, m - fromM, toM - m);
  let sum = 0;
  const position: [number, number, number] = [0, 0, 0];
  const look: [number, number, number] = [0, 0, 0];
  for (let i = -SIDE_SAMPLES; i <= SIDE_SAMPLES; i++) {
    const off = (i / SIDE_SAMPLES) * reach;
    const weight = Math.exp(-(off ** 2) / (2 * SMOOTHING_M ** 2));
    const at = recordedAt(points, m + off);
    sum += weight;
    for (const k of [0, 1, 2] as const) {
      position[k] += weight * at.position[k];
      look[k] += weight * at.look[k];
    }
  }
  return {
    position: [position[0] / sum, position[1] / sum, position[2] / sum],
    yaw: levelShare(look) < LEVEL_SHARE ? lastYaw(points, m) : yawOf(look),
    pitch: clamp(
      Math.atan2(look[1], Math.hypot(look[0], look[2])),
      -STEEPEST,
      STEEPEST,
    ),
  };
}

/** Another part of the walk has to be this much nearer, metres, to be taken
 *  for the nearest: where a walk passes the same place twice, it would change
 *  with every step. */
const NEARER_M = 1;
/** Metres along the walk that count as the same part. */
const SAME_PART_M = 4;

/** The metre of the walk nearest to `position`, for somebody last near
 *  `atM`. */
export function nearestMetre(
  path: WalkPath,
  position: Vector3,
  atM: number,
): number {
  let [best, least] = [atM, Infinity];
  for (const { points } of path.pieces) {
    for (const point of points) {
      const far = Math.hypot(
        point.position[0] - position[0],
        point.position[1] - position[1],
        point.position[2] - position[2],
      );
      const same = Math.abs(point.atM - atM) <= SAME_PART_M;
      const cost = same ? far : far + NEARER_M;
      if (cost < least) [best, least] = [point.atM, cost];
    }
  }
  return best;
}

/** The turn from one angle to another the short way round, radians. */
export const turnBetween = (from: number, to: number): number =>
  Math.atan2(Math.sin(to - from), Math.cos(to - from));

/** How fast a walk goes at `atM`, m/s: slower where the view turns. */
export function paceAt(path: WalkPath, atM: number): number {
  const ahead = 0.5;
  const turn =
    Math.abs(
      turnBetween(poseAt(path, atM).yaw, poseAt(path, atM + ahead).yaw),
    ) / ahead;
  return clamp(TURN_RATE / Math.max(turn, 1e-3), SLOWEST, PACE);
}
