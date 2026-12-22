// Simple shapes as lists of triangles, for a renderer without a library.
// One vertex: position 3, normal 3, colour 3, material 1, surface place 2.

import type { Vec2, Vec3 } from "./places";

export const TAU = Math.PI * 2;
/** Numbers per vertex. */
export const STRIDE = 12;
/** What the fragment shader draws on a surface. */
export const MATERIAL = {
  stone: 0,
  paving: 1,
  wall: 2,
  code: 3,
  leaf: 4,
  sky: 5,
  gloss: 6,
} as const;

export const map3 = (
  a: Vec3,
  f: (value: number, axis: 0 | 1 | 2) => number,
): Vec3 => [f(a[0], 0), f(a[1], 1), f(a[2], 2)];

export const unit = (v: Vec3): Vec3 => {
  const length = Math.hypot(...v);
  return map3(v, (x) => x / length);
};

export const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

type Three<T> = readonly [T, T, T];
/** A point and its normal. */
type Knot = readonly [point: Vec3, normal: Vec3];
/** A point of a surface; both parameters run from 0 to 1. */
type Surface = (u: number, v: number) => Vec3;

const NO_PLACE: Three<Vec2> = [
  [0, 0],
  [0, 0],
  [0, 0],
];

export class Mesh {
  readonly vertices: number[] = [];

  #triangle(
    knots: Three<Knot>,
    color: Vec3,
    material: number,
    places: Three<Vec2>,
  ): void {
    knots.forEach(([point, normal], i) => {
      const place = places[i] ?? [0, 0];
      this.vertices.push(...point, ...normal, ...color, material, ...place);
    });
  }

  /** A flat four-cornered face, `w` by `h` metres for the shader. */
  quad(
    corners: readonly [Vec3, Vec3, Vec3, Vec3],
    normal: Vec3,
    color: Vec3,
    material: number = MATERIAL.stone,
    w = 1,
    h = 1,
  ): void {
    const [a, b, c, d] = corners.map((p): Knot => [p, normal]) as [
      Knot,
      Knot,
      Knot,
      Knot,
    ];
    this.#triangle([a, b, c], color, material, [
      [0, 0],
      [w, 0],
      [w, h],
    ]);
    this.#triangle([a, c, d], color, material, [
      [0, 0],
      [w, h],
      [0, h],
    ]);
  }

  /** A box standing on `at`, turned by `turn`. */
  box(
    at: Vec3,
    size: Vec3,
    color: Vec3,
    {
      turn = 0,
      side = MATERIAL.stone,
      front = side,
    }: { turn?: number; side?: number; front?: number } = {},
  ): void {
    const [cx, cy, z0] = at;
    const [sx, sy, sz] = size;
    const c = Math.cos(turn);
    const s = Math.sin(turn);
    const corner = ([x, y]: Vec2, z: number): Vec3 => [
      cx + (c * x * sx - s * y * sy) / 2,
      cy + (s * x * sx + c * y * sy) / 2,
      z0 + z * sz,
    ];
    const [a, b, d, e]: [Vec2, Vec2, Vec2, Vec2] = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ];
    const sides: [Vec2, Vec2][] = [
      [a, b],
      [b, d],
      [d, e],
      [e, a],
    ];
    sides.forEach(([p, q], i) => {
      const nx = (p[0] + q[0]) / 2;
      const ny = (p[1] + q[1]) / 2;
      this.quad(
        [corner(p, 0), corner(q, 0), corner(q, 1), corner(p, 1)],
        [c * nx - s * ny, s * nx + c * ny, 0],
        color,
        i === 0 ? front : side,
        i % 2 ? sy : sx,
        sz,
      );
    });
    this.quad(
      [corner(a, 1), corner(b, 1), corner(d, 1), corner(e, 1)],
      [0, 0, 1],
      color,
      MATERIAL.stone,
      sx,
      sy,
    );
    if (z0 > 0.01) {
      this.quad(
        [corner(e, 0), corner(d, 0), corner(b, 0), corner(a, 0)],
        [0, 0, -1],
        color,
      );
    }
  }

  /** A smooth surface of `nu` by `nv` faces; its normals come from its shape. */
  sheet(
    nu: number,
    nv: number,
    surface: Surface,
    color: Vec3,
    material: number = MATERIAL.stone,
  ): void {
    const e = 0.002;
    const knot = (i: number, j: number): Knot => {
      const u = i / nu;
      const v = j / nv;
      const point = surface(u, v);
      const [u0, u1] = [surface(u - e, v), surface(u + e, v)];
      const [v0, v1] = [surface(u, v - e), surface(u, v + e)];
      const normal = cross(
        map3(u1, (x, k) => x - u0[k]),
        map3(v1, (x, k) => x - v0[k]),
      );
      return Math.hypot(...normal) > 1e-12
        ? [point, unit(normal)]
        : [point, [0, 0, point[2] > 0 ? 1 : -1]];
    };
    const column = (i: number) =>
      Array.from({ length: nv + 1 }, (_, j) => knot(i, j));
    let left = column(0);
    for (let i = 1; i <= nu; i++) {
      const right = column(i);
      for (let j = 0; j < nv; j++) {
        const [a, d, b, c] = [left[j], left[j + 1], right[j], right[j + 1]];
        if (a && b && c && d) {
          this.#triangle([a, b, c], color, material, NO_PLACE);
          this.#triangle([a, c, d], color, material, NO_PLACE);
        }
      }
      left = right;
    }
  }

  /** A round bar between two points, with a radius at each end. */
  bar(
    a: Vec3,
    b: Vec3,
    [r0, r1]: Vec2,
    color: Vec3,
    material: number = MATERIAL.stone,
    faces = 12,
  ): void {
    const along = unit(map3(b, (x, k) => x - a[k]));
    const up: Vec3 = Math.abs(along[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
    const u = unit(cross(along, up));
    const t = cross(along, u);
    this.sheet(
      faces,
      1,
      (q, k) => {
        const c = Math.cos(q * TAU);
        const s = Math.sin(q * TAU);
        const r = r0 + (r1 - r0) * k;
        return map3(
          a,
          (x, i) => x + (b[i] - x) * k + (u[i] * c + t[i] * s) * r,
        );
      },
      color,
      material,
    );
  }

  ball([cx, cy, cz]: Vec3, r: number, color: Vec3, material: number): void {
    this.sheet(
      28,
      16,
      (q, k) => {
        const f = Math.min(1, Math.max(0, k)) * Math.PI;
        return [
          cx + Math.cos(q * TAU) * Math.sin(f) * r,
          cy + Math.sin(q * TAU) * Math.sin(f) * r,
          cz - Math.cos(f) * r,
        ];
      },
      color,
      material,
    );
  }

  /** A flat round tile of radius `r` and height `h` with a softened rim. */
  disc(
    [cx, cy, z]: Vec3,
    [r, h]: Vec2,
    color: Vec3,
    material: number = MATERIAL.stone,
    faces = 32,
  ): void {
    const profile: readonly Vec2[] = [
      [0, h],
      [r * 0.86, h],
      [r * 0.96, h * 0.8],
      [r, h * 0.35],
      [r, 0],
    ];
    this.sheet(
      faces,
      4,
      (q, k) => {
        const x = Math.min(3.999, Math.max(0, k * 4));
        const i = Math.floor(x);
        const f = x - i;
        const [r0, h0] = profile[i] ?? [0, 0];
        const [r1, h1] = profile[i + 1] ?? [0, 0];
        const radius = r0 + (r1 - r0) * f;
        return [
          cx + Math.sin(q * TAU) * radius,
          cy + Math.cos(q * TAU) * radius,
          z + h0 + (h1 - h0) * f,
        ];
      },
      color,
      material,
    );
  }
}
