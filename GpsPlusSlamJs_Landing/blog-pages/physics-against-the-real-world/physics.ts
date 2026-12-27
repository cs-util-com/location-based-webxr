// A grid of small cubes and a ball that can hit them. Everything here runs in
// fixed steps and uses no clock and no random number: the same grid and the
// same throw always give the same path, down to the last digit.

import { AXES, castRay, colorAt, type Vec3 } from "./room";

/** seconds per step */
export const STEP = 1 / 240;
export const RADIUS = 0.115;
const GRAVITY = 9.81;

/** Where a ball touches a surface: the way out, and how far. */
export interface Contact {
  n: Vec3;
  depth: number;
}

/** Anything a ball can hit. */
export interface Surface {
  /** A surface that never lies still lets no ball fall asleep. */
  readonly restless?: boolean;
  /** Fills `out` and returns true when a ball of radius `r` at `p` touches. */
  contact(p: Vec3, r: number, out: Contact): boolean;
}

/** Distance reading to cube: a point this far behind the surface is in it. */
const inside = (cell: number): number => Math.min(0.35 * cell, 0.06);

const along = (from: Vec3, d: Vec3, t: number): Vec3 => [
  from[0] + d[0] * t,
  from[1] + d[1] * t,
  from[2] + d[2] * t,
];

export class Grid implements Surface {
  /** readings per cube */
  readonly hits: Uint16Array;
  /** 1 where a cube can be hit */
  readonly solid: Uint8Array;
  readonly color: Uint32Array;

  /** `origin` is a corner of the grid, `dims` the number of cubes per axis. */
  constructor(
    readonly cell: number,
    private readonly origin: Vec3,
    private readonly dims: Vec3,
  ) {
    const size = dims[0] * dims[1] * dims[2];
    this.hits = new Uint16Array(size);
    this.solid = new Uint8Array(size);
    this.color = new Uint32Array(size);
  }

  /** Index of the cube at a grid position; -1 outside the grid. */
  index(cube: Vec3): number {
    const n = this.dims;
    if (AXES.some((a) => cube[a] < 0 || cube[a] >= n[a])) {
      return -1;
    }
    return cube[0] + n[0] * (cube[1] + n[1] * cube[2]);
  }

  /** Index of the cube around a point; -1 outside the grid. */
  indexAt(p: Vec3): number {
    const { origin: o, cell } = this;
    return this.index([
      Math.floor((p[0] - o[0]) / cell),
      Math.floor((p[1] - o[1]) / cell),
      Math.floor((p[2] - o[2]) / cell),
    ]);
  }

  /** Middle of the cube with index `i`. */
  center(i: number): Vec3 {
    const { dims: n, origin: o, cell } = this;
    return [
      o[0] + ((i % n[0]) + 0.5) * cell,
      o[1] + ((Math.floor(i / n[0]) % n[1]) + 0.5) * cell,
      o[2] + (Math.floor(i / (n[0] * n[1])) + 0.5) * cell,
    ];
  }

  private isSolid(cube: Vec3): boolean {
    const i = this.index(cube);
    return i >= 0 && this.solid[i] === 1;
  }

  /** The cube a distance reading would count for: just behind the surface. */
  cubeSeen(from: Vec3, d: Vec3): number {
    const hit = castRay(from, d);
    return hit ? this.indexAt(along(from, d, hit.t + inside(this.cell))) : -1;
  }

  /** One distance reading. Returns the cube it counted for, or -1. */
  addReading(from: Vec3, d: Vec3): number {
    const hit = castRay(from, d);
    if (!hit) {
      return -1;
    }
    const i = this.indexAt(along(from, d, hit.t + inside(this.cell)));
    if (i < 0) {
      return -1;
    }
    const before = this.hits[i]!;
    if (before === 0) {
      this.color[i] = colorAt(hit.solid, ...along(from, d, hit.t + 0.004));
    }
    this.hits[i] = Math.min(before + 1, 65535);
    return i;
  }

  clear(): void {
    this.hits.fill(0);
    this.solid.fill(0);
  }

  contact(p: Vec3, r: number, out: Contact): boolean {
    const { origin: o, cell } = this;
    const lo = AXES.map((a) => Math.floor((p[a] - r - o[a]) / cell)) as Vec3;
    const hi = AXES.map((a) => Math.floor((p[a] + r - o[a]) / cell)) as Vec3;
    let best = r * r;
    let found = false;
    for (let z = lo[2]; z <= hi[2]; z++) {
      for (let y = lo[1]; y <= hi[1]; y++) {
        for (let x = lo[0]; x <= hi[0]; x++) {
          const d2 = this.touch(p, r, [x, y, z], best, out);
          if (d2 < best) {
            best = d2;
            found = true;
          }
        }
      }
    }
    return found;
  }

  /** Squared distance to one cube; fills `out` when it is below `best`. */
  private touch(
    p: Vec3,
    r: number,
    cube: Vec3,
    best: number,
    out: Contact,
  ): number {
    if (!this.isSolid(cube)) {
      return Infinity;
    }
    const { origin: o, cell } = this;
    const away = AXES.map((a) => {
      const low = o[a] + cube[a] * cell;
      return p[a] - Math.min(Math.max(p[a], low), low + cell);
    }) as Vec3;
    const d2 = away[0] ** 2 + away[1] ** 2 + away[2] ** 2;
    if (d2 >= best) {
      return Infinity;
    }
    if (d2 > 1e-12) {
      const d = Math.sqrt(d2);
      out.n = [away[0] / d, away[1] / d, away[2] / d];
      out.depth = r - d;
    } else {
      this.pushOut(p, r, cube, out);
    }
    return d2;
  }

  /** The middle of the ball is inside a cube: leave by the nearest free side. */
  private pushOut(p: Vec3, r: number, cube: Vec3, out: Contact): void {
    const { origin: o, cell } = this;
    let best = Infinity;
    out.n = [0, 1, 0];
    for (const a of AXES) {
      for (const side of [-1, 1]) {
        const next: Vec3 = [...cube];
        next[a] += side;
        const share = (p[a] - o[a]) / cell - cube[a];
        const d = (side > 0 ? 1 - share : share) * cell;
        if (d < best && !this.isSolid(next)) {
          best = d;
          out.n = [0, 0, 0];
          out.n[a] = side;
        }
      }
    }
    out.depth = r + (best === Infinity ? cell : best);
  }
}

/** A grid big enough for the whole room. */
export function roomGrid(cell: number, offsetX = 0, offsetZ = 0): Grid {
  const pad = Math.max(0.4, cell);
  const start = (half: number, offset: number): number =>
    -Math.ceil((half + pad) / cell) * cell + offset - (offset > 0 ? cell : 0);
  const x = start(2.08, offsetX);
  const y = -Math.ceil(pad / cell) * cell;
  const z = start(1.6, offsetZ);
  return new Grid(
    cell,
    [x, y, z],
    [
      Math.ceil((2.08 + pad - x) / cell),
      Math.ceil((2.4 + cell - y) / cell),
      Math.ceil((1.6 + pad - z) / cell),
    ],
  );
}

export interface Ball {
  p: Vec3;
  v: Vec3;
  readonly bounce: number;
  /** how much the ground slows a rolling ball: more on upholstery */
  readonly drag: number;
  /** seconds since the throw */
  t: number;
  /** steps for which it has hardly moved */
  still: number;
  asleep: boolean;
  /** real bounces so far */
  hits: number;
}

export const newBall = (
  p: Vec3,
  v: Vec3,
  bounce: number,
  drag = 1.7,
): Ball => ({
  p: [...p],
  v: [...v],
  bounce,
  drag,
  t: 0,
  still: 0,
  asleep: false,
  hits: 0,
});

const OUT: Contact = { n: [0, 1, 0], depth: 0 };
/** Below this speed a touch is no bounce. */
const SOFT = 0.35;

function pushBack(b: Ball, { n, depth }: Contact): boolean {
  const { p, v } = b;
  for (const a of AXES) {
    p[a] += n[a] * depth;
  }
  const into = v[0] * n[0] + v[1] * n[1] + v[2] * n[2];
  if (into >= 0) {
    return false;
  }
  const bounces = into < -SOFT;
  const lose = (1 + (bounces ? b.bounce : 0)) * into;
  // A bounce costs a little of the sideways speed as well.
  const keep = bounces ? 0.9 : 1;
  const out = into - lose;
  for (const a of AXES) {
    const side = v[a] - n[a] * into;
    v[a] = n[a] * out + side * keep;
  }
  return bounces;
}

/** Slows a ball that touches something and lets it sleep once it lies still. */
function settle(b: Ball, touching: boolean, restless: boolean): void {
  const { v } = b;
  if (touching) {
    const roll = 1 - b.drag * STEP;
    v[0] *= roll;
    v[2] *= roll;
  }
  b.still = touching && Math.hypot(...v) < 0.09 ? b.still + 1 : 0;
  if (b.still > 40 && !restless) {
    b.asleep = true;
    b.v = [0, 0, 0];
  }
}

/** One fixed step. `onHit` is called for every real bounce. */
export function stepBall(
  b: Ball,
  surface: Surface,
  onHit?: (b: Ball) => void,
): void {
  b.t += STEP;
  if (b.asleep) {
    return;
  }
  const { p, v } = b;
  v[1] -= GRAVITY * STEP;
  for (const a of AXES) {
    p[a] += v[a] * STEP;
  }
  let touching = false;
  for (let k = 0; k < 4 && surface.contact(p, RADIUS, OUT); k++) {
    touching = true;
    if (pushBack(b, OUT)) {
      b.hits++;
      onHit?.(b);
    }
  }
  settle(b, touching, surface.restless ?? false);
}

/** Speed that carries a ball from `from` to `to` in `time` seconds. */
export const aim = (from: Vec3, to: Vec3, time: number): Vec3 => [
  (to[0] - from[0]) / time,
  (to[1] - from[1]) / time + 0.5 * GRAVITY * time,
  (to[2] - from[2]) / time,
];

/** Two balls that overlap push each other apart and wake up. */
export function bump(a: Ball, b: Ball): void {
  const n = AXES.map((k) => b.p[k] - a.p[k]) as Vec3;
  const d = Math.hypot(...n);
  if ((a.asleep && b.asleep) || d >= 2 * RADIUS || d === 0) {
    return;
  }
  for (const ball of [a, b]) {
    ball.asleep = false;
    ball.still = 0;
  }
  let apart = 0;
  for (const k of AXES) {
    n[k] /= d;
    a.p[k] -= (n[k] * (2 * RADIUS - d)) / 2;
    b.p[k] += (n[k] * (2 * RADIUS - d)) / 2;
    apart += (b.v[k] - a.v[k]) * n[k];
  }
  if (apart >= 0) {
    return;
  }
  for (const k of AXES) {
    a.v[k] += 0.8 * apart * n[k];
    b.v[k] -= 0.8 * apart * n[k];
  }
}
