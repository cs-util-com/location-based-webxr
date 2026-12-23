// Where things stand in the square, and how they move about. Metres: x is
// east, y is north, z is up; the empty plinth stands at 0,0. The movements are
// written by hand to show an idea; nothing here computes an alignment.

import { clamp01 } from "../../src/clamp01";
import { soft } from "./motion";

export type Vec2 = readonly [x: number, y: number];
export type Vec3 = readonly [x: number, y: number, z: number];

export const PLINTH_HEIGHT = 0.86;
export const CODE: Vec3 = [2.2, -0.45, 1.12];
export const PIN: Vec2 = [-1.08, -0.95];
export const DOTS: readonly Vec2[] = [
  [-0.5, -1.62],
  [0.02, -1.55],
  [0.52, -1.38],
  [0.94, -1.06],
  [1.2, -0.6],
  [1.32, -0.06],
  [1.28, 0.48],
];

/** South of the plinth, as an angle around it. */
export const SOUTH = -Math.PI / 2;

/** A place beside the plinth, as seen by someone standing at the angle `az`. */
export function beside(az: number, right: number, away = 0): Vec2 {
  const c = Math.cos(az);
  const s = Math.sin(az);
  return [-s * right - c * away, c * right - s * away];
}

/** The same angle, between -PI and PI. */
export const wrapAngle = (a: number): number =>
  Math.atan2(Math.sin(a), Math.cos(a));

/** Takes the items in turn, starting again after the last one. */
export function inTurn<T>(items: readonly [T, ...T[]]): {
  next: () => T;
  restart: () => void;
} {
  let n = 0;
  return {
    next: () => items[n++ % items.length] ?? items[0],
    restart: () => {
      n = 0;
    },
  };
}

/** Jumps of everything virtual: to the right, away. */
export const SLIPS: readonly [Vec2, ...Vec2[]] = [
  [0.8, 0.12],
  [-0.62, 0.3],
  [0.55, -0.42],
  [-0.9, 0.05],
];

/** Wrong places of the sculpture alone: to the right, away, turned by. */
export const FITS: readonly [Vec3, ...Vec3[]] = [
  [1.12, 0.1, 0.25],
  [-0.98, 0.35, -0.6],
  [1.0, -0.6, 0.4],
];

const WALK_ARC = 2.1;
/** The sculpture before the walk: x, y, turned by. */
export const WALK_START: Vec3 = [...beside(SOUTH, 1.15, 0.05), 0.4];

/**
 * The reader's place and the sculpture's error after a part of the walk.
 *
 * @param walked 0 at the start, 1 at the end
 */
export function walkPose(walked: number): {
  fitX: number;
  fitY: number;
  fitR: number;
  az: number;
} {
  const done = soft(clamp01(walked * 1.06));
  // A walk makes the fit better, never perfect.
  const left = 0.35 + 0.65 * (1 - done) ** 1.15;
  const a = Math.sin(walked * Math.PI) * 0.35;
  const [x, y, r] = WALK_START;
  return {
    fitX: (x * Math.cos(a) - y * Math.sin(a)) * left,
    fitY: (x * Math.sin(a) + y * Math.cos(a)) * left,
    fitR: r * left,
    az: SOUTH - walked * WALK_ARC,
  };
}
