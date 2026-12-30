/**
 * The camera's own movement: it eases after the metre of the walk where the
 * store says the person wants to be. And the view of a stretch without a line,
 * from outside. Pure.
 *
 * @see camera-ease.ts.md
 */

import { MathUtils } from "three";

import type { SplatBounds } from "../splat-view/splat-bounds.js";
import type { PathPose } from "./walk-path.js";

const { clamp } = MathUtils;

/** m/s: the view is never thrown along faster than this. */
const TOP_SPEED = 5;
/** What is so near that it is there, metres. */
const THERE_M = 0.004;
/** How fast it follows, per second. */
const RATE = 7;

export interface EaseOptions {
  /** Reduced motion: nothing glides. */
  readonly calm: boolean;
  /** The slider is dragged: the camera keeps up with it at any speed. */
  readonly dragged: boolean;
}

/** The metre the camera is at `dt` seconds later; `to` itself once it is
 *  there. */
export function eased(
  from: number,
  to: number,
  dt: number,
  { calm, dragged }: EaseOptions,
): number {
  if (calm) return to;
  const way = to - from;
  const step = way * (1 - Math.exp(-dt * RATE));
  const taken = dragged ? step : clamp(step, -TOP_SPEED * dt, TOP_SPEED * dt);
  return Math.abs(way - taken) > THERE_M ? from + taken : to;
}

/** How much of half the picture is left free below a stretch seen from
 *  outside: the controls are there. */
const ROOM = 0.25;
/** From how high a stretch without a line is looked at, radians. */
const OUTSIDE_PITCH = -0.6;

/** The view of a stretch from outside, near enough for its box to fill the
 *  picture. `fov` is the narrower angle of view, radians. */
export function outsideView({ min, max }: SplatBounds, fov: number): PathPose {
  const middle = [0, 1, 2].map((k) => ((min[k] ?? 0) + (max[k] ?? 0)) / 2);
  const radius = Math.max(
    0.5,
    Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) / 2,
  );
  const far = (radius * (1 + ROOM)) / Math.sin(fov / 2);
  const pitch = OUTSIDE_PITCH;
  // Moved down across the view, so that the stretch stands above the middle.
  const down = (far * Math.tan(fov / 2) * ROOM) / (1 + ROOM);
  const flat = Math.cos(pitch) * far - Math.sin(-pitch) * -down;
  return {
    position: [
      middle[0] ?? 0,
      (middle[1] ?? 0) - Math.sin(pitch) * far - Math.cos(pitch) * down,
      (middle[2] ?? 0) + flat,
    ],
    yaw: 0,
    pitch,
  };
}
