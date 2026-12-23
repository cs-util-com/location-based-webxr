/**
 * The camera's own movement: it eases after where the store says the person
 * wants to be, and from that comes the view: on the line, one step aside,
 * high above the walk, or round a stretch from outside. Pure.
 *
 * @see camera-ease.ts.md
 */

import type { Vector3 } from "gps-plus-slam-app-framework/core";
import { MathUtils } from "three";

import type { SplatBounds } from "../splat-view/splat-bounds.js";
import type { ViewerState } from "./viewer-slice.js";
import {
  type PathPose,
  poseAt,
  turnBetween,
  type WalkPath,
} from "./walk-path.js";

const { clamp } = MathUtils;

/** Where the camera is on its way to what the person wants. */
export interface Eased {
  readonly atM: number;
  readonly yaw: number;
  readonly pitch: number;
  readonly side: number;
  readonly lift: number;
  readonly near: number;
}

/** m/s: a swipe never throws the view faster than this. */
const TOP_SPEED = 5;

/** Where the person wants to be, which is also where a leap puts them. */
export const wantedOf = (s: ViewerState): Eased => ({
  atM: s.atM,
  ...s.aside,
  lift: s.lift,
  near: s.near,
});

/** What is so near that it is there. */
const THERE: Readonly<Record<keyof Eased, number>> = {
  atM: 0.004,
  yaw: 0.001,
  pitch: 0.001,
  side: 0.001,
  lift: 0.002,
  near: 0.002,
};
/** How fast each part follows, per second. */
const RATE: Readonly<Record<keyof Eased, number>> = {
  atM: 7,
  yaw: 9,
  pitch: 9,
  side: 6,
  lift: 5,
  near: 9,
};
const PARTS = Object.keys(THERE) as readonly (keyof Eased)[];

export interface EaseOptions {
  /** Reduced motion: nothing glides. */
  readonly calm: boolean;
  /** The dot is dragged: the camera keeps up with it at any speed. */
  readonly dragged: boolean;
}

/** The camera `dt` seconds later. */
export function eased(
  from: Eased,
  to: Eased,
  dt: number,
  { calm, dragged }: EaseOptions,
): Eased {
  if (calm) return to;
  const next = { ...to };
  for (const part of PARTS) {
    // Half a turn left and half a turn right are the same view.
    const way =
      part === "yaw" ? turnBetween(from.yaw, to.yaw) : to[part] - from[part];
    let step = way * (1 - Math.exp(-dt * RATE[part]));
    if (part === "atM" && !dragged) {
      step = clamp(step, -TOP_SPEED * dt, TOP_SPEED * dt);
    }
    if (Math.abs(way - step) > THERE[part]) next[part] = from[part] + step;
  }
  return next;
}

export const isThere = (at: Eased, wanted: Eased): boolean =>
  PARTS.every((part) => at[part] === wanted[part]);

const smooth = (t: number): number => t * t * (3 - 2 * t);

/** The view on the walk, or on the way up to `above`, the view of all of
 *  it. */
export function walkView(
  path: WalkPath,
  at: Eased,
  above: () => PathPose,
): PathPose {
  const { position, yaw, pitch } = poseAt(path, at.atM);
  const [cos, sin] = [Math.cos(yaw), Math.sin(yaw)];
  const eye: Vector3 = [
    position[0] + cos * at.side,
    position[1],
    position[2] - sin * at.side,
  ];
  const view = {
    position: eye,
    yaw: yaw + at.yaw,
    pitch: clamp(pitch + at.pitch, -1.5, 1.5),
  };
  if (at.lift <= 0) return view;
  const top = above();
  const t = smooth(at.lift);
  const mix = (a: number, b: number): number => a + (b - a) * t;
  return {
    position: [
      mix(eye[0], top.position[0]),
      // Up first, then back: a straight way leads through a tree's crown.
      mix(eye[1], top.position[1]) + Math.sin(t * Math.PI) * 4,
      mix(eye[2], top.position[2]),
    ],
    yaw: view.yaw + turnBetween(view.yaw, top.yaw) * t,
    pitch: mix(view.pitch, top.pitch),
  };
}

/** How much of half the picture is left free below a stretch seen from
 *  outside: the controls are there. */
const ROOM = 0.25;
/** From how high a stretch without a line is looked at, radians. */
const OUTSIDE_PITCH = -0.6;

/** The view of a stretch from outside: turned round its middle, near enough
 *  for its box to fill the picture. `fov` is the narrower angle of view,
 *  radians. */
export function outsideView(
  { min, max }: SplatBounds,
  at: Pick<Eased, "yaw" | "pitch" | "near">,
  fov: number,
): PathPose {
  const middle = [0, 1, 2].map((k) => ((min[k] ?? 0) + (max[k] ?? 0)) / 2);
  const radius = Math.max(
    0.5,
    Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) / 2,
  );
  const far = (radius * (1 + ROOM)) / Math.sin(fov / 2) / at.near;
  // Never from below the ground.
  const pitch = clamp(OUTSIDE_PITCH + at.pitch, -1.4, -0.05);
  // Moved down across the view, so that the stretch stands above the middle.
  const down = (far * Math.tan(fov / 2) * ROOM) / (1 + ROOM);
  const flat = Math.cos(pitch) * far - Math.sin(-pitch) * -down;
  return {
    position: [
      (middle[0] ?? 0) + Math.sin(at.yaw) * flat,
      (middle[1] ?? 0) - Math.sin(pitch) * far - Math.cos(pitch) * down,
      (middle[2] ?? 0) + Math.cos(at.yaw) * flat,
    ],
    yaw: at.yaw,
    pitch,
  };
}
