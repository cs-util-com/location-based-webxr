/**
 * The low-polygon plants of the trials, each in a unit box standing on y 0.
 * Every vertex has a shade, and says whether it takes the leaf's colour (0) or
 * the second one (1): a flower's head, a stem.
 * A trial: no sidecar and no test yet.
 */
import * as THREE from "three";

type P = readonly [number, number, number];

/** The same numbers at every visit. */
export function dice(seed: number): () => number {
  let s = (seed * 2654435761) >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

export class Shape {
  private readonly position: number[] = [];
  private readonly normal: number[] = [];
  private readonly shade: number[] = [];

  /** A triangle; `up` lights it as the ground it stands on. */
  tri(a: P, b: P, c: P, shades: P, part = 0, up = false): void {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]] as const;
    const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]] as const;
    const n = up
      ? [0, 1, 0]
      : [
          u[1] * v[2] - u[2] * v[1],
          u[2] * v[0] - u[0] * v[2],
          u[0] * v[1] - u[1] * v[0],
        ];
    const l = Math.hypot(n[0]!, n[1]!, n[2]!) || 1;
    [a, b, c].forEach((p, i) => {
      this.position.push(...p);
      this.normal.push(n[0]! / l, n[1]! / l, n[2]! / l);
      this.shade.push(shades[i]!, part);
    });
  }

  /** A blade: from its foot over a knee to its tip. */
  blade(foot: P, tip: P, width: number, turn: number, low = 0.72, part = 0) {
    const [wx, wz] = [
      (Math.cos(turn) * width) / 2,
      (Math.sin(turn) * width) / 2,
    ];
    const knee: P = [
      foot[0] + (tip[0] - foot[0]) * 0.35,
      foot[1] + (tip[1] - foot[1]) * 0.6,
      foot[2] + (tip[2] - foot[2]) * 0.35,
    ];
    const mid = low + (1.12 - low) * 0.6;
    const a: P = [foot[0] - wx, foot[1], foot[2] - wz];
    const b: P = [foot[0] + wx, foot[1], foot[2] + wz];
    const c: P = [knee[0] + wx * 0.8, knee[1], knee[2] + wz * 0.8];
    const d: P = [knee[0] - wx * 0.8, knee[1], knee[2] - wz * 0.8];
    this.tri(a, b, c, [low, low, mid], part, true);
    this.tri(a, c, d, [low, mid, mid], part, true);
    this.tri(d, c, tip, [mid, mid, 1.16], part, true);
  }

  /** A blade of one triangle, for grass that is short or far. */
  spike(foot: P, tip: P, width: number, turn: number, low = 0.72): void {
    const [wx, wz] = [
      (Math.cos(turn) * width) / 2,
      (Math.sin(turn) * width) / 2,
    ];
    const a: P = [foot[0] - wx, foot[1], foot[2] - wz];
    const b: P = [foot[0] + wx, foot[1], foot[2] + wz];
    this.tri(a, b, tip, [low, low, 1.14], 0, true);
  }

  /** A lumpy ball. */
  ball(c: P, r: P, rand: () => number, detail = 0, part = 0, jitter = 0.16) {
    const ico = new THREE.IcosahedronGeometry(1, detail);
    const at = ico.getAttribute("position");
    const moved = new Map<string, number>();
    const corner = (i: number): P => {
      const [x, y, z] = [at.getX(i), at.getY(i), at.getZ(i)];
      const key = [x, y, z].map((n) => n.toFixed(3)).join();
      let f = moved.get(key);
      if (f === undefined) {
        f = 1 - jitter + rand() * jitter * 2;
        moved.set(key, f);
      }
      return [
        c[0] + x * r[0] * f,
        Math.max(0, c[1] + y * r[1] * f),
        c[2] + z * r[2] * f,
      ];
    };
    const shadeOf = (p: P): number => 0.62 + 0.5 * Math.min(1, p[1]);
    for (let i = 0; i < at.count; i += 3) {
      const [p, q, s] = [corner(i), corner(i + 1), corner(i + 2)];
      this.tri(p, q, s, [shadeOf(p), shadeOf(q), shadeOf(s)], part);
    }
    ico.dispose();
  }

  /** A stem or trunk between two heights. */
  stem(from: P, to: P, r0: number, r1: number, sides: number, part = 1): void {
    for (let i = 0; i < sides; i += 1) {
      const [a, b] = [i, i + 1].map((n) => (n / sides) * Math.PI * 2) as [
        number,
        number,
      ];
      const p = (q: P, r: number, t: number): P => [
        q[0] + Math.cos(t) * r,
        q[1],
        q[2] + Math.sin(t) * r,
      ];
      this.tri(p(from, r0, a), p(to, r1, a), p(to, r1, b), [0.85, 1, 1], part);
      this.tri(
        p(from, r0, a),
        p(to, r1, b),
        p(from, r0, b),
        [0.85, 1, 0.85],
        part,
      );
    }
  }

  /** Rings of `[y, radius]` with a pole at both ends, as a crown. */
  hull(
    sides: number,
    rings: readonly (readonly [number, number])[],
    rand: () => number,
    [low, high]: readonly [number, number] = [0, 1],
    jitter = 0.1,
    part = 0,
  ): void {
    const span = high - low;
    const pts = rings.map(([y, r], k) =>
      Array.from({ length: sides }, (_, i): P => {
        const a = ((i + (k % 2) * 0.5) / sides) * Math.PI * 2;
        const f = r * (1 - jitter + rand() * jitter * 2);
        return [
          Math.cos(a) * f,
          low + span * (y + (rand() - 0.5) * jitter * 0.5),
          Math.sin(a) * f,
        ];
      }),
    );
    const shade = (p: P): number => 0.66 + 0.44 * ((p[1] - low) / span);
    const put = (a: P, b: P, c: P) => {
      this.tri(a, b, c, [shade(a), shade(b), shade(c)], part);
    };
    const [bottom, top]: [P, P] = [
      [0, low, 0],
      [0, high, 0],
    ];
    const at = (k: number, i: number): P => pts[k]![i % sides]!;
    for (let i = 0; i < sides; i += 1) {
      put(bottom, at(0, i), at(0, i + 1));
      put(top, at(pts.length - 1, i + 1), at(pts.length - 1, i));
      for (let k = 0; k + 1 < pts.length; k += 1) {
        if (k % 2 === 0) {
          put(at(k, i), at(k + 1, i), at(k, i + 1));
          put(at(k, i + 1), at(k + 1, i), at(k + 1, i + 1));
        } else {
          put(at(k, i), at(k + 1, i + 1), at(k, i + 1));
          put(at(k, i), at(k + 1, i), at(k + 1, i + 1));
        }
      }
    }
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(this.position, 3),
    );
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.normal, 3));
    g.setAttribute(
      "plantShade",
      new THREE.Float32BufferAttribute(this.shade, 2),
    );
    return g;
  }
}

/** A tuft: `count` blades that lean out from its middle. */
export function tuft(
  count: number,
  lean: number,
  width: number,
  low = 0.72,
  seed = 1,
  isPlain = false,
): Shape {
  const s = new Shape();
  const rand = dice(seed);
  for (let i = 0; i < count; i += 1) {
    const a = ((i + rand() * 0.7) / count) * Math.PI * 2;
    const r = 0.1 + rand() * 0.34;
    const tall = 0.62 + rand() * 0.38;
    const out = r + lean * (0.5 + rand() * 0.5);
    (isPlain ? s.spike : s.blade).call(
      s,
      [Math.cos(a) * r, 0, Math.sin(a) * r],
      [Math.cos(a) * out, tall, Math.sin(a) * out],
      width,
      a + Math.PI / 2 + (rand() - 0.5),
      low,
    );
  }
  return s;
}

/** Small flowers on stalks over a few leaves. */
export function flowers(
  count: number,
  head: number,
  seed = 2,
  leaves = 4,
): Shape {
  const s = tuft(leaves, 0.24, 0.1, 0.7, seed);
  const rand = dice(seed + 9);
  for (let i = 0; i < count; i += 1) {
    const a = (i / count) * Math.PI * 2 + rand();
    const r = 0.12 + rand() * 0.42;
    const y = 0.68 + rand() * 0.3;
    const [x, z] = [Math.cos(a) * r, Math.sin(a) * r];
    s.blade([x * 0.6, 0, z * 0.6], [x, y, z], 0.03, a, 0.8);
    // A star of three crossing petals, seen from everywhere.
    const h = head * (0.8 + rand() * 0.5);
    for (let j = 0; j < 4; j += 1) {
      const [p, q] = [j, j + 1].map((n) => (n / 4) * Math.PI * 2 + a) as [
        number,
        number,
      ];
      s.tri(
        [x, y - h * 0.3, z],
        [x + Math.cos(p) * h, y + h * 0.35, z + Math.sin(p) * h],
        [x + Math.cos(q) * h, y + h * 0.35, z + Math.sin(q) * h],
        [0.8, 1.1, 1],
        1,
        true,
      );
    }
  }
  return s;
}

export function shrub(seed: number, fine: boolean): Shape {
  const s = new Shape();
  const rand = dice(seed);
  const balls: [P, P][] = [
    [
      [0, 0.42, 0],
      [0.36, 0.5, 0.36],
    ],
    [
      [0.24, 0.3, 0.12],
      [0.26, 0.36, 0.26],
    ],
    [
      [-0.2, 0.28, 0.2],
      [0.27, 0.34, 0.27],
    ],
    [
      [0.02, 0.3, -0.26],
      [0.27, 0.36, 0.24],
    ],
  ];
  for (const [c, r] of balls) s.ball(c, r, rand, fine ? 1 : 0, 0, 0.13);
  return s;
}

/** A metre of hedge: a clipped block with an uneven skin. */
export function hedge(seed: number): Shape {
  const s = new Shape();
  const rand = dice(seed);
  const box = new THREE.BoxGeometry(1.06, 1, 1, 3, 3, 2).toNonIndexed();
  const at = box.getAttribute("position");
  const moved = new Map<string, P>();
  const corner = (i: number): P => {
    const [x, y, z] = [at.getX(i), at.getY(i), at.getZ(i)];
    const key = [x, y, z].map((n) => n.toFixed(3)).join();
    let p = moved.get(key);
    if (p === undefined) {
      const top = y > 0.4 ? 0.88 : 1;
      p = [
        x + (rand() - 0.5) * 0.09,
        Math.max(0, y + 0.5 + (rand() - 0.5) * 0.08),
        z * top + (rand() - 0.5) * 0.17,
      ];
      moved.set(key, p);
    }
    return p;
  };
  for (let i = 0; i < at.count; i += 3) {
    const pts = [corner(i), corner(i + 1), corner(i + 2)] as const;
    const patch = 0.9 + rand() * 0.2;
    const shades = pts.map((p) => (0.6 + 0.48 * p[1]) * patch);
    s.tri(...pts, shades as unknown as P);
  }
  return s;
}

/** Tall stalks with brown heads, at the water. */
export function reeds(): Shape {
  const s = tuft(11, 0.2, 0.05, 0.6, 5);
  const rand = dice(17);
  for (let i = 0; i < 4; i += 1) {
    const a = rand() * 6.28;
    const r = rand() * 0.36;
    const [x, z] = [Math.cos(a) * r, Math.sin(a) * r];
    const y = 0.78 + rand() * 0.2;
    s.blade([x, 0, z], [x, y, z], 0.025, a, 0.75);
    s.stem([x, y - 0.12, z], [x, y + 0.02, z], 0.026, 0.022, 4);
  }
  return s;
}

export function maize(): Shape {
  const s = new Shape();
  const rand = dice(23);
  s.blade([0, 0, 0], [0, 1, 0], 0.07, 0.4, 0.6);
  s.blade([0, 0, 0], [0, 0.98, 0], 0.07, 1.9, 0.6);
  for (let i = 0; i < 8; i += 1) {
    const a = i * 2.6 + rand() * 0.5;
    const y = 0.12 + (i / 8) * 0.68;
    const out = 0.42 + rand() * 0.16;
    const [c, d] = [Math.cos(a), Math.sin(a)];
    const w = 0.055;
    const mid: P = [c * out * 0.5, y + 0.2, d * out * 0.5];
    const end: P = [c * out, y + 0.05, d * out];
    s.tri(
      [0, y, 0],
      [mid[0] - d * w, mid[1], mid[2] + c * w],
      [mid[0] + d * w, mid[1], mid[2] - c * w],
      [0.75, 1.05, 0.95],
      0,
      true,
    );
    s.tri(
      [mid[0] - d * w, mid[1], mid[2] + c * w],
      end,
      [mid[0] + d * w, mid[1], mid[2] - c * w],
      [1.05, 1.15, 0.95],
      0,
      true,
    );
  }
  for (let i = 0; i < 3; i += 1) {
    s.blade([0, 0.9, 0], [(i - 1) * 0.12, 1.08, 0.04], 0.03, i, 0.9, 1);
  }
  return s;
}

/** Corn on the stalk: a dense tuft with pale heads. */
export function cereal(): Shape {
  const s = tuft(8, 0.16, 0.06, 0.62, 31, true);
  const rand = dice(37);
  for (let i = 0; i < 7; i += 1) {
    const a = rand() * 6.28;
    const r = 0.1 + rand() * 0.42;
    const [x, z] = [Math.cos(a) * r, Math.sin(a) * r];
    const y = 0.8 + rand() * 0.18;
    s.blade([x, y - 0.12, z], [x + 0.06, y + 0.08, z], 0.055, a, 0.95, 1);
  }
  return s;
}

/** A piece of a vine row: a stake, a trunk, and leaves on the wire. */
export function vine(): Shape {
  const s = new Shape();
  const rand = dice(41);
  s.stem([-0.02, 0, 0], [0, 0.98, 0], 0.018, 0.018, 3);
  s.stem([0.28, 0, 0.02], [0.24, 0.32, 0], 0.028, 0.02, 4);
  for (const [x, y, r] of [
    [-0.38, 0.5, 0.25],
    [-0.02, 0.46, 0.26],
    [0.34, 0.5, 0.25],
    [-0.2, 0.76, 0.24],
    [0.18, 0.78, 0.23],
    [0.5, 0.74, 0.2],
  ] as const) {
    s.ball([x, y, 0], [r, r * 0.85, 0.17], rand, 0, 0, 0.22);
  }
  return s;
}

export function fern(): Shape {
  const s = new Shape();
  const rand = dice(43);
  for (let i = 0; i < 7; i += 1) {
    const a = (i / 7) * Math.PI * 2 + rand() * 0.4;
    const [c, d] = [Math.cos(a), Math.sin(a)];
    const out = 0.36 + rand() * 0.14;
    const y = 0.7 + rand() * 0.3;
    const w = 0.11;
    const mid: P = [c * out * 0.55, y, d * out * 0.55];
    const [l, r]: [P, P] = [
      [mid[0] - d * w, y - 0.03, mid[2] + c * w],
      [mid[0] + d * w, y - 0.03, mid[2] - c * w],
    ];
    s.tri([0, 0, 0], l, r, [0.55, 0.95, 0.85], 0, true);
    s.tri(l, [c * out, y * 0.55, d * out], r, [0.95, 1.15, 0.85], 0, true);
  }
  return s;
}

export function rock(seed: number): Shape {
  const s = new Shape();
  s.ball([0, 0.28, 0], [0.5, 0.6, 0.42], dice(seed), 0, 0, 0.24);
  return s;
}
