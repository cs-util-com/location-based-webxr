/**
 * Moving freely through a splat, off the walked line: steps and turns of a
 * view, what a tap points at, and how far the splats reach. The horizon is
 * always level. Pure.
 *
 * @see free-move.ts.md
 */

import type { Vector3 } from "gps-plus-slam-app-framework/core";
import { MathUtils } from "three";

import type { SplatBounds } from "../splat-view/splat-bounds.js";
import { type PathPose, turnBetween } from "./walk-path.js";

const { clamp } = MathUtils;

/** Never straight up or down: there is no left and right there. */
const MOST_PITCH = 1.45;
/** Round something farther away a small turn throws one out of the place. */
const MOST_PIVOT_M = 8;
const LEAST_PIVOT_M = 0.3;
/** Metres off the middle one can always go, however small the splat is. */
const LEAST_ROOM_M = 4;

/** Metres ahead, to the right and straight up. */
export interface Step {
  readonly ahead?: number;
  readonly right?: number;
  readonly up?: number;
}

/** The splats held now, as somebody moves among them. */
export interface Place {
  readonly solid: readonly Vector3[];
  readonly middle: Vector3;
  /** How far most of them are from the middle, metres. */
  readonly farM: number;
}

const sum = (a: Vector3, b: Vector3, times: number): Vector3 => [
  a[0] + b[0] * times,
  a[1] + b[1] * times,
  a[2] + b[2] * times,
];
const between = (a: Vector3, b: Vector3): Vector3 => sum(b, a, -1);
const dot = (a: Vector3, b: Vector3): number =>
  a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** The way a view looks, its right, and the top of its picture; each of
 *  length 1. */
function axesOf({ yaw, pitch }: Pick<PathPose, "yaw" | "pitch">) {
  const [sin, cos] = [Math.sin(yaw), Math.cos(yaw)];
  const [rise, flat] = [Math.sin(pitch), Math.cos(pitch)];
  const ahead: Vector3 = [-sin * flat, rise, -cos * flat];
  const right: Vector3 = [cos, 0, -sin];
  const top: Vector3 = [sin * rise, flat, cos * rise];
  return { ahead, right, top };
}

/** Moved in metres; ahead is where one looks. */
export function moved(
  view: PathPose,
  { ahead = 0, right = 0, up = 0 }: Step,
): PathPose {
  const axes = axesOf(view);
  const on = sum(sum(view.position, axes.ahead, ahead), axes.right, right);
  return { ...view, position: sum(on, [0, 1, 0], up) };
}

export const turned = (
  view: PathPose,
  yaw: number,
  pitch: number,
): PathPose => ({
  ...view,
  yaw: view.yaw + yaw,
  pitch: clamp(view.pitch + pitch, -MOST_PITCH, MOST_PITCH),
});

/** Turned round the point `farM` ahead, which stays where it is. */
export function turnedRound(
  view: PathPose,
  farM: number,
  yaw: number,
  pitch: number,
): PathPose {
  const { position } = moved(view, { ahead: farM });
  return moved({ ...turned(view, yaw, pitch), position }, { ahead: -farM });
}

/** Points the reach of a place is taken from, at most. */
const REACH_POINTS = 6000;
/** Times as far from the middle as half of the splats: background. */
const BACKGROUND_TIMES = 10;

/** The place the boxes make together; null for none. */
function placeIn(boxes: readonly SplatBounds[]): Place | null {
  if (boxes.length === 0) return null;
  const on = (axis: 0 | 1 | 2): [low: number, high: number] => [
    Math.min(...boxes.map((b) => b.min[axis])),
    Math.max(...boxes.map((b) => b.max[axis])),
  ];
  const [x, y, z] = [on(0), on(1), on(2)];
  const low: Vector3 = [x[0], y[0], z[0]];
  const across = between(low, [x[1], y[1], z[1]]);
  return {
    solid: [],
    middle: sum(low, across, 0.5),
    farM: Math.hypot(...across) / 2,
  };
}

/** The place these splats make. A few far away do not count, and neither does
 *  a background: sky and what a window shows stand many times farther off than
 *  the things one walks among, and would make a small room a wide one. Where
 *  none is solid it is as large as `boxes`, those of all the splats; null for none. */
export function placeOf(
  solid: readonly Vector3[],
  boxes: readonly SplatBounds[] = [],
): Place | null {
  const step = Math.ceil(solid.length / REACH_POINTS);
  const some = solid.filter((_, i) => i % step === 0);
  if (some.length === 0) return placeIn(boxes);
  const share = (values: number[], part: number): number =>
    values.sort((a, b) => a - b)[Math.floor(values.length * part)] ?? 0;
  const middleOn = (axis: 0 | 1 | 2): number =>
    share(
      some.map((p) => p[axis]),
      0.5,
    );
  const middle: Vector3 = [middleOn(0), middleOn(1), middleOn(2)];
  const off = some.map((p) => Math.hypot(...between(middle, p)));
  const background = share(off, 0.5) * BACKGROUND_TIMES;
  const farM = share(
    off.filter((m) => m <= background),
    0.9,
  );
  return { solid, middle, farM };
}

/** Metres from the middle nobody gets beyond. */
const roomOf = ({ farM }: Place): number => Math.max(LEAST_ROOM_M, farM * 3);

/** Kept near the splats, so that nobody gets lost. */
export function kept(view: PathPose, place: Place): PathPose {
  const off = between(place.middle, view.position);
  const far = Math.hypot(...off);
  const most = roomOf(place);
  return far <= most
    ? view
    : { ...view, position: sum(place.middle, off, most / far) };
}

/** m/s: in a small room a walking pace goes through the wall in a second. */
export const topSpeedIn = ({ farM }: Place): number =>
  clamp(farM * 0.3, 0.5, 5);

/** Fewer splats than this on a ray are strays that float in the air. */
const LEAST_HITS = 3;

/** Metres to the thing a ray meets, null for nothing. `way` has length 1. */
export function hitBy(
  solid: readonly Vector3[],
  from: Vector3,
  way: Vector3,
): number | null {
  const met: number[] = [];
  for (const point of solid) {
    const off = between(from, point);
    const along = dot(off, way);
    if (along < 0.2) continue;
    const beside = Math.sqrt(Math.max(0, dot(off, off) - along ** 2));
    if (beside < 0.02 + 0.025 * along) met.push(along);
  }
  if (met.length < LEAST_HITS) return null;
  met.sort((a, b) => a - b);
  return met[Math.floor(met.length * 0.15)] ?? null;
}

/** Metres to what stands in the middle of the picture, to turn round it. */
export const pivotIn = (place: Place, view: PathPose): number =>
  Math.min(
    MOST_PIVOT_M,
    hitBy(place.solid, view.position, axesOf(view).ahead) ??
      Math.max(1, place.farM * 0.6),
  );

/** `pivotM` brought closer by the factor e^`closer`, as far as makes sense. */
export const pivotCloser = (
  place: Place,
  pivotM: number,
  closer: number,
): number => clamp(pivotM * Math.exp(-closer), LEAST_PIVOT_M, roomOf(place));

/** The view that faces what was tapped, most of the way there, and the metres
 *  that are left; null when nothing was tapped. `x` and `y` are the tap as
 *  tangents to the right and up. `keep` is the share of the way, and at least
 *  the metres, to stay away. */
export function goneTo(
  place: Place,
  view: PathPose,
  { x, y }: { readonly x: number; readonly y: number },
  keep: { readonly share: number; readonly leastM: number },
): { readonly view: PathPose; readonly leftM: number } | null {
  const { ahead, right, top } = axesOf(view);
  const long = Math.hypot(1, x, y);
  const way = sum(
    sum(sum([0, 0, 0], ahead, 1 / long), right, x / long),
    top,
    y / long,
  );
  const far = hitBy(place.solid, view.position, way);
  if (far === null) return null;
  const leftM = Math.min(far, Math.max(keep.leastM, far * keep.share));
  const facing: PathPose = {
    position: view.position,
    yaw: Math.atan2(-way[0], -way[2]),
    pitch: clamp(Math.asin(clamp(way[1], -1, 1)), -MOST_PITCH, MOST_PITCH),
  };
  return { view: moved(facing, { ahead: far - leftM }), leftM };
}

/** Between two views, 0 for `from` and 1 for `to`, the short way round. */
export function mixed(from: PathPose, to: PathPose, t: number): PathPose {
  return {
    position: sum(from.position, between(from.position, to.position), t),
    yaw: from.yaw + turnBetween(from.yaw, to.yaw) * t,
    pitch: from.pitch + (to.pitch - from.pitch) * t,
  };
}

/** By hand the picture sticks to the finger; a way of its own takes a second. */
const RATE = { byHand: 14, farOff: 4 } as const;
const FAR_OFF_M = 0.6;

/** The view `dt` seconds later on its way to `to`; `to` itself once it is
 *  there. */
export function easedView(from: PathPose, to: PathPose, dt: number): PathPose {
  const far = Math.hypot(...between(from.position, to.position));
  const turn = Math.max(
    Math.abs(turnBetween(from.yaw, to.yaw)),
    Math.abs(to.pitch - from.pitch),
  );
  if (far < 0.002 && turn < 0.0008) return to;
  const rate = far > FAR_OFF_M ? RATE.farOff : RATE.byHand;
  return mixed(from, to, 1 - Math.exp(-dt * rate));
}
