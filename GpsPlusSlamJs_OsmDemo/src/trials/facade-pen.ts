/**
 * TRIAL. Collects the small geometry of fronts and roofs: plain faces with a
 * colour, a kind the shader draws a pattern for, and how far they are seen.
 */
import * as THREE from "three";

/** What the shader draws on a face. */
export const FACE = {
  plain: 0,
  bars: 1,
  stripes: 2,
  glass: 3,
  lattice: 4,
  letters: 5,
  louvre: 7,
  solar: 8,
  clock: 9,
  planks: 10,
  leaves: 11,
  gold: 12,
} as const;

type V3 = readonly [number, number, number];

/** A place with its own axes: `s` along, `d` out, `h` up. ENU metres. */
export interface Stand {
  readonly x: number;
  readonly y: number;
  readonly h: number;
  /** The unit vector along; out is at its right hand. */
  readonly ax: number;
  readonly ay: number;
  readonly ox: number;
  readonly oy: number;
}

export const standAt = (
  x: number,
  y: number,
  h: number,
  yaw: number,
): Stand => ({
  x,
  y,
  h,
  ax: Math.cos(yaw),
  ay: Math.sin(yaw),
  ox: Math.sin(yaw),
  oy: -Math.cos(yaw),
});

export const tint = (rgb: number, f: number): number => {
  const one = (k: number): number =>
    Math.max(0, Math.min(255, Math.round(((rgb >> k) & 255) * f)));
  return (one(16) << 16) | (one(8) << 8) | one(0);
};
export const mix = (a: number, b: number, t: number): number => {
  const one = (k: number): number =>
    Math.round(((a >> k) & 255) * (1 - t) + ((b >> k) & 255) * t);
  return (one(16) << 16) | (one(8) << 8) | one(0);
};

export class FacadePen {
  private pos: number[] = [];
  private nor: number[] = [];
  private col: number[] = [];
  private fx: number[] = [];
  private idx: number[] = [];
  private shadePos: number[] = [];
  private shadeA: number[] = [];
  private shadeIdx: number[] = [];
  private stand: Stand = standAt(0, 0, 0, 0);
  /** How far what follows is seen, metres. */
  reach = 300;

  on(stand: Stand): this {
    this.stand = stand;
    return this;
  }

  private at(s: number, d: number, h: number): V3 {
    const { x, y, ax, ay, ox, oy } = this.stand;
    return [x + ax * s + ox * d, this.stand.h + h, -(y + ay * s + oy * d)];
  }

  /** A convex face through local points [s, d, h], seen from `out`. */
  face(
    points: readonly V3[],
    out: V3,
    rgb: number,
    kind = 0,
    uv?: readonly (readonly [number, number])[],
  ): void {
    const { ax, ay, ox, oy } = this.stand;
    const n: V3 = [
      ax * out[0] + ox * out[1],
      out[2],
      -(ay * out[0] + oy * out[1]),
    ];
    const l = Math.hypot(...n) || 1;
    const world = points.map(([s, d, h]) => this.at(s, d, h));
    const [a, b, c] = world as [V3, V3, V3];
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]] as const;
    const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]] as const;
    const g =
      (u[1] * v[2] - u[2] * v[1]) * n[0] +
      (u[2] * v[0] - u[0] * v[2]) * n[1] +
      (u[0] * v[1] - u[1] * v[0]) * n[2];
    const first = this.pos.length / 3;
    world.forEach((p, i) => {
      this.pos.push(...p);
      this.nor.push((n[0] / l) * 127, (n[1] / l) * 127, (n[2] / l) * 127, 0);
      this.col.push(
        (rgb >> 16) & 255,
        (rgb >> 8) & 255,
        rgb & 255,
        Math.min(255, this.reach / 4),
      );
      const [tu, tv] = uv?.[i] ?? [0, 0];
      this.fx.push(tu, tv, kind);
    });
    for (let k = 1; k + 1 < points.length; k += 1) {
      if (g >= 0) this.idx.push(first, first + k, first + k + 1);
      else this.idx.push(first, first + k + 1, first + k);
    }
  }

  /** A rectangle facing out, `uv` in metres from its lower left. */
  panel(
    s0: number,
    s1: number,
    h0: number,
    h1: number,
    d: number,
    rgb: number,
    kind = 0,
    bothSides = false,
  ): void {
    const p: V3[] = [
      [s0, d, h0],
      [s1, d, h0],
      [s1, d, h1],
      [s0, d, h1],
    ];
    const uv = [
      [0, 0],
      [s1 - s0, 0],
      [s1 - s0, 1],
      [0, 1],
    ] as const;
    this.face(p, [0, 1, 0], rgb, kind, uv);
    if (bothSides) this.face(p, [0, -1, 0], rgb, kind, uv);
  }

  /** A box from the wall out; without its back and, if so asked, its ends. */
  box(
    s0: number,
    s1: number,
    h0: number,
    h1: number,
    d0: number,
    d1: number,
    rgb: number,
    kind = 0,
    faces = "ftbe",
  ): void {
    const w = s1 - s0;
    const uv = [
      [0, 0],
      [w, 0],
      [w, h1 - h0],
      [0, h1 - h0],
    ] as const;
    if (faces.includes("f"))
      this.face(
        [
          [s0, d1, h0],
          [s1, d1, h0],
          [s1, d1, h1],
          [s0, d1, h1],
        ],
        [0, 1, 0],
        rgb,
        kind,
        uv,
      );
    if (faces.includes("r"))
      this.face(
        [
          [s0, d0, h0],
          [s1, d0, h0],
          [s1, d0, h1],
          [s0, d0, h1],
        ],
        [0, -1, 0],
        rgb,
        kind,
        uv,
      );
    if (faces.includes("t"))
      this.face(
        [
          [s0, d0, h1],
          [s1, d0, h1],
          [s1, d1, h1],
          [s0, d1, h1],
        ],
        [0, 0, 1],
        rgb,
      );
    if (faces.includes("b"))
      this.face(
        [
          [s0, d0, h0],
          [s1, d0, h0],
          [s1, d1, h0],
          [s0, d1, h0],
        ],
        [0, 0, -1],
        rgb,
      );
    if (faces.includes("e")) {
      const e = d1 - d0;
      const ev = [
        [0, 0],
        [e, 0],
        [e, h1 - h0],
        [0, h1 - h0],
      ] as const;
      for (const [s, o] of [
        [s0, -1],
        [s1, 1],
      ] as const)
        this.face(
          [
            [s, d0, h0],
            [s, d1, h0],
            [s, d1, h1],
            [s, d0, h1],
          ],
          [o, 0, 0],
          rgb,
          kind,
          ev,
        );
    }
  }

  /** A round body on the middle of the stand: radius below, above. */
  round(
    s: number,
    d: number,
    r0: number,
    r1: number,
    h0: number,
    h1: number,
    rgb: number,
    kind = 0,
    sides = 9,
  ): void {
    const ring = (r: number, h: number, i: number): V3 => {
      const a = (i / sides) * Math.PI * 2;
      return [s + Math.cos(a) * r, d + Math.sin(a) * r, h];
    };
    for (let i = 0; i < sides; i += 1) {
      const m = ((i + 0.5) / sides) * Math.PI * 2;
      const step = (Math.PI * 2 * r0) / sides;
      this.face(
        r1 === 0
          ? [ring(r0, h0, i), ring(r0, h0, i + 1), [s, d, h1]]
          : [
              ring(r0, h0, i),
              ring(r0, h0, i + 1),
              ring(r1, h1, i + 1),
              ring(r1, h1, i),
            ],
        [Math.cos(m), Math.sin(m), (r0 - r1) / Math.max(0.01, h1 - h0)],
        rgb,
        kind,
        [
          [i * step, 0],
          [(i + 1) * step, 0],
          [(i + 1) * step, h1 - h0],
          [i * step, h1 - h0],
        ],
      );
    }
    if (r1 > 0)
      this.face(
        Array.from({ length: sides }, (_, i) => ring(r1, h1, i)),
        [0, 0, 1],
        rgb,
      );
  }

  /** Dark air on the wall: `a0` at the lower edge, `a1` at the upper. */
  shade(
    s0: number,
    s1: number,
    h0: number,
    h1: number,
    a0: number,
    a1: number,
    d = 0.02,
  ): void {
    const first = this.shadePos.length / 3;
    for (const [s, h, a] of [
      [s0, h0, a0],
      [s1, h0, a0],
      [s1, h1, a1],
      [s0, h1, a1],
    ] as const) {
      this.shadePos.push(...this.at(s, d, h));
      this.shadeA.push(a, this.reach);
    }
    // Either way round: the material draws both sides.
    this.shadeIdx.push(
      first,
      first + 1,
      first + 2,
      first,
      first + 2,
      first + 3,
    );
  }

  get triangles(): number {
    return (this.idx.length + this.shadeIdx.length) / 3;
  }

  build(): {
    solid: THREE.BufferGeometry | undefined;
    shade: THREE.BufferGeometry | undefined;
  } {
    const f32 = (a: number[], n: number) =>
      new THREE.BufferAttribute(new Float32Array(a), n);
    let solid: THREE.BufferGeometry | undefined;
    if (this.idx.length > 0) {
      solid = new THREE.BufferGeometry();
      solid.setAttribute("position", f32(this.pos, 3));
      solid.setAttribute(
        "normal",
        new THREE.BufferAttribute(new Int8Array(this.nor), 4, true),
      );
      solid.setAttribute(
        "facePaint",
        new THREE.BufferAttribute(new Uint8Array(this.col), 4, true),
      );
      solid.setAttribute("faceFx", f32(this.fx, 3));
      solid.setIndex(this.idx);
      solid.computeBoundingSphere();
    }
    let shade: THREE.BufferGeometry | undefined;
    if (this.shadeIdx.length > 0) {
      shade = new THREE.BufferGeometry();
      shade.setAttribute("position", f32(this.shadePos, 3));
      shade.setAttribute("shadeAt", f32(this.shadeA, 2));
      shade.setIndex(this.shadeIdx);
      shade.computeBoundingSphere();
    }
    return { solid, shade };
  }
}
