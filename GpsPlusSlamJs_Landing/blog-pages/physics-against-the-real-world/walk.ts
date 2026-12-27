// The invented recording: a phone carried through the room, looking around.

import { roomGrid, type Grid } from "./physics";
import { AXES, castRay, type Vec3 } from "./room";

type Stop = readonly [number, number, number, number, number, number];

/** Where the phone is and what it looks at, along the walk. */
const PATH: readonly Stop[] = [
  [-1.15, 1.45, 1.75, 0.35, 0.3, -0.9],
  [-0.5, 1.5, 1.6, 0.2, 0.35, -1.1],
  [0.35, 1.5, 1.5, -0.7, 0.35, -1.0],
  [1.05, 1.55, 1.25, -1.2, 0.3, -0.5],
  [0.75, 1.6, -0.35, 1.3, 0.3, 0.5],
  [0.2, 1.6, -0.6, -0.4, 0.0, 1.0],
  [-0.9, 1.6, -0.5, -1.5, 0.4, 0.7],
  [-1.1, 1.55, 0.6, 0.9, 0.7, -1.6],
];

/** half width and half height of the phone's picture at one metre */
export const FOV_X = 0.62;
export const FOV_Y = 0.47;

/** Position of the phone and the directions forward, right and up. */
export interface Pose {
  p: Vec3;
  f: Vec3;
  r: Vec3;
  up: Vec3;
}

const spline = (a: number, b: number, c: number, d: number, t: number) =>
  0.5 *
  (2 * b +
    (c - a) * t +
    (2 * a - 5 * b + 4 * c - d) * t * t +
    (3 * b - a - 3 * c + d) * t * t * t);

const unit = (v: Vec3): Vec3 => {
  const l = Math.hypot(...v);
  return [v[0] / l, v[1] / l, v[2] / l];
};

/** The phone at `u` of the walk, 0 to 1; values outside are clamped. */
export function phoneAt(u: number): Pose {
  const last = PATH.length - 1;
  const s = Math.min(Math.max(u, 0), 1) * last;
  const i = Math.min(Math.floor(s), last - 1);
  const stop = (k: number): Stop => PATH[Math.min(Math.max(k, 0), last)]!;
  const [a, b, c, d] = [stop(i - 1), stop(i), stop(i + 1), stop(i + 2)];
  const at = (k: 0 | 1 | 2 | 3 | 4 | 5): number =>
    spline(a[k], b[k], c[k], d[k], s - i);
  const p: Vec3 = [at(0), at(1), at(2)];
  const f = unit([at(3) - p[0], at(4) - p[1], at(5) - p[2]]);
  const r = unit([-f[2], 0, f[0]]);
  const up: Vec3 = [
    r[1] * f[2] - r[2] * f[1],
    r[2] * f[0] - r[0] * f[2],
    r[0] * f[1] - r[1] * f[0],
  ];
  return { p, f, r, up };
}

/** Direction through the picture point (a, b), both -1 to 1. */
export function phoneRay({ f, r, up }: Pose, a: number, b: number): Vec3 {
  const x = a * FOV_X;
  const y = b * FOV_Y;
  return unit(AXES.map((k) => f[k] + r[k] * x + up[k] * y) as Vec3);
}

/** One picture of distances: `w` by `h` readings, in metres, top row first. */
export function depthPicture(
  pose: Pose,
  w: number,
  h: number,
  out: Float32Array,
): void {
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const d = phoneRay(
        pose,
        ((i + 0.5) / w) * 2 - 1,
        1 - ((j + 0.5) / h) * 2,
      );
      out[j * w + i] = castRay(pose.p, d)?.t ?? Infinity;
    }
  }
}

/** The whole walk as cubes, with the moment at which each was first seen. */
export interface Recording {
  readonly grid: Grid;
  /** 0 to 1 per cube; above 1 for one never seen */
  readonly birth: Float32Array;
  /** the cubes that were seen, oldest first */
  readonly order: readonly number[];
}

const PICTURES = 60;

/**
 * Walks once through the room and collects every reading. Works in slices with
 * `pause` between them, so that the page stays smooth meanwhile.
 */
export async function recordWalk(
  cell: number,
  pause: () => Promise<void>,
): Promise<Recording> {
  const grid = roomGrid(cell);
  const birth = new Float32Array(grid.solid.length).fill(2);
  for (let k = 0; k <= PICTURES; k++) {
    const pose = phoneAt(k / PICTURES);
    for (let j = 0; j < 45; j++) {
      for (let i = 0; i < 60; i++) {
        const d = phoneRay(pose, (i / 59) * 2 - 1, (j / 44) * 2 - 1);
        const cube = grid.addReading(pose.p, d);
        if (cube >= 0 && birth[cube]! > 1) {
          birth[cube] = k / PICTURES;
          grid.solid[cube] = 1;
        }
      }
    }
    if (k % 6 === 5) {
      await pause();
    }
  }
  const order = [...birth.keys()]
    .filter((i) => birth[i]! <= 1)
    .sort((a, b) => birth[a]! - birth[b]! || a - b);
  return { grid, birth, order };
}

/** How many cubes of the walk were known at `u`: the first so many of `order`. */
export function knownAt(
  { birth, order }: Pick<Recording, "birth" | "order">,
  u: number,
): number {
  let low = 0;
  let high = order.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (birth[order[middle]!]! <= u + 1e-6) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }
  return low;
}

const NEAR: Vec3 = [255, 232, 150];
const MIDDLE: Vec3 = [224, 78, 44];
const FAR: Vec3 = [44, 22, 34];

/** Near is butter yellow, far runs through red into the dark. 0 to 255. */
export function depthColor(metres: number): Vec3 {
  const k = Math.min(Math.max((metres - 0.75) / 2.5, 0), 1) * 2;
  const [from, to, m] = k < 1 ? [NEAR, MIDDLE, k] : [MIDDLE, FAR, k - 1];
  return AXES.map((a) => from[a] + (to[a] - from[a]) * m) as Vec3;
}
