// Points, smooth lines, repeatable chance, and the projection of the park.
//
// The plan has x to the east and y to the south, in metres. The ground is the
// plan turned so that the glass front of the hall faces the reader: x runs to
// the lower right of the picture, y to the lower left, z up.

export const TAU = Math.PI * 2;

export interface Point {
  x: number;
  y: number;
}
/** A place in the picture, in pixels. */
export type Px = readonly [x: number, y: number];
export type Pair = readonly [x: number, y: number];

export const V = (x: number, y: number): Point => ({ x, y });
export const clamp = (v: number, a: number, b: number): number =>
  Math.min(b, Math.max(a, v));
export const mix = (a: number, b: number, k: number): number => a + (b - a) * k;
export const mixV = (a: Point, b: Point, k: number): Point =>
  V(mix(a.x, b.x, k), mix(a.y, b.y, k));
export const dist = (a: Point, b: Point): number =>
  Math.hypot(a.x - b.x, a.y - b.y);
/** The same angle, between -PI and PI. */
export const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
export const rotate = (p: Point, a: number): Point =>
  V(
    p.x * Math.cos(a) - p.y * Math.sin(a),
    p.x * Math.sin(a) + p.y * Math.cos(a),
  );

/** @throws {RangeError} when the list has no such item */
export function item<T>(list: readonly T[], i: number): T {
  const found = list[i];
  if (found === undefined) {
    throw new RangeError(`no item ${i} in a list of ${list.length}`);
  }
  return found;
}

export function lengthOf(line: readonly Point[]): number {
  let length = 0;
  let last = line[0];
  for (const p of line) {
    length += last ? dist(p, last) : 0;
    last = p;
  }
  return length;
}

/** The place after `d` metres of a line; its end when the line is shorter. */
export function along(line: readonly Point[], d: number): Point {
  let left = d;
  let last = item(line, 0);
  for (const p of line) {
    const n = dist(p, last);
    if (n > 0 && left <= n) {
      return mixV(last, p, left / n);
    }
    left -= n;
    last = p;
  }
  return last;
}

/** A smooth line through the given points, with a point about every `step`. */
export function curve(points: readonly Pair[], step = 0.4): Point[] {
  const line: Point[] = [];
  const at = (i: number) => item(points, clamp(i, 0, points.length - 1));
  for (let i = 0; i < points.length - 1; i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    const n = Math.max(
      2,
      Math.ceil(Math.hypot(c[0] - b[0], c[1] - b[1]) / step),
    );
    for (let k = 0; k < n; k++) {
      const t = k / n;
      const f = (j: 0 | 1) =>
        0.5 *
        (2 * b[j] +
          (c[j] - a[j]) * t +
          (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t +
          (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t * t * t);
      line.push(V(f(0), f(1)));
    }
  }
  line.push(V(...at(points.length - 1)));
  return line;
}

export interface Random {
  /** Evenly between 0 and 1. */
  next: () => number;
  /** Around 0, with a standard deviation of 1. */
  gauss: () => number;
}

/** Chance that is the same on every visit. */
export function randomFrom(seed: number): Random {
  let s = seed >>> 0;
  const next = () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const gauss = () =>
    Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(TAU * next());
  return { next, gauss };
}

/* ---------- the projection ---------- */

export const KX = Math.SQRT1_2;
export const KY = 1 / Math.sqrt(6);
export const KZ = Math.sqrt(2 / 3);
/** A circle on the ground is an ellipse of this height. */
export const FLAT = 1 / Math.sqrt(3);

export const toGround = (p: Point): Point => V(p.y - 16, 64 - p.x);
export const toPlan = (g: Point): Point => V(64 - g.y, g.x + 16);

/** From the ground to pixels: `s` pixels a metre, its zero at `ox`, `oy`. */
export class Lens {
  s = 10;
  ox = 0;
  oy = 0;

  constructor(s = 10, ox = 0, oy = 0) {
    this.set(s, ox, oy);
  }

  set(s: number, ox: number, oy: number): void {
    this.s = s;
    this.ox = ox;
    this.oy = oy;
  }

  at(x: number, y: number, z = 0): Px {
    const { s } = this;
    return [
      (x - y) * KX * s + this.ox,
      (x + y) * KY * s - z * KZ * s + this.oy,
    ];
  }

  /** A place of the plan. Some thousand calls a frame, so it makes no object. */
  atPlan(p: Point, z = 0): Px {
    return this.at(p.y - 16, 64 - p.x, z);
  }

  /** The place on the ground that is drawn at a pixel. */
  ground(px: number, py: number): Point {
    const a = (px - this.ox) / (KX * this.s);
    const b = (py - this.oy) / (KY * this.s);
    return V((a + b) / 2, (b - a) / 2);
  }
}
