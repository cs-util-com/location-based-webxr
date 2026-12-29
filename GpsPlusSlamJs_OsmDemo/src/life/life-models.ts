/**
 * The models of what moves in the city, made of a few dozen flat faces each:
 * nothing is downloaded.
 *
 * A model looks along -z, its foot at the origin, in metres. Each vertex says
 * whose colour it has, how it moves and whether it glows at night.
 *
 * @see life-models.ts.md
 */

import * as THREE from "three";

/** Whose colour a face has: its own, or one of the instance's. */
export const TINT = {
  own: 0,
  first: 1,
  second: 2,
  skin: 3,
  hair: 4,
  flag: 5,
} as const;
/** What glows at night. */
export const GLOW = { none: 0, head: 1, tail: 2, window: 3 } as const;
/** How a vertex moves; the shader has the same numbers. */
export const MOVE = {
  none: 0,
  limb: 1,
  wing: 2,
  spin: 3,
  cloth: 4,
  nod: 5,
  wheel: 6,
} as const;

type V3 = readonly [number, number, number];
type Rgb = number;

interface Paint {
  readonly rgb: Rgb;
  readonly tint?: number;
  readonly glow?: number;
  /** The kind of movement, how much, and the pivot's height and depth. */
  readonly move?: readonly [number, number, number, number];
}

const NONE = [0, 0, 0, 0] as const;

export class Kit {
  private readonly at: number[] = [];
  private readonly rgb: number[] = [];
  private readonly look: number[] = [];
  private readonly move: number[] = [];

  tri(a: V3, b: V3, c: V3, paint: Paint): this {
    for (const p of [a, b, c]) {
      this.at.push(...p);
      this.rgb.push(
        ((paint.rgb >> 16) & 255) / 255,
        ((paint.rgb >> 8) & 255) / 255,
        (paint.rgb & 255) / 255,
      );
      this.look.push(paint.tint ?? 0, paint.glow ?? 0);
      this.move.push(...(paint.move ?? NONE));
    }
    return this;
  }

  quad(a: V3, b: V3, c: V3, d: V3, paint: Paint): this {
    return this.tri(a, b, c, paint).tri(a, c, d, paint);
  }

  /** A box between two corners. */
  box([x0, y0, z0]: V3, [x1, y1, z1]: V3, paint: Paint): this {
    return this.loft(
      [
        [
          [x0, y0, z1],
          [x1, y0, z1],
          [x1, y0, z0],
          [x0, y0, z0],
        ],
        [
          [x0, y1, z1],
          [x1, y1, z1],
          [x1, y1, z0],
          [x0, y1, z0],
        ],
      ],
      paint,
    );
  }

  /**
   * Skin over rings with the same number of points, counter-clockwise seen
   * from the end the rings go to; both ends are closed.
   */
  loft(rings: readonly (readonly V3[])[], paint: Paint, ends = true): this {
    for (let r = 1; r < rings.length; r += 1) {
      const [low, high] = [rings[r - 1]!, rings[r]!];
      low.forEach((a, i) => {
        const j = (i + 1) % low.length;
        this.quad(a, low[j]!, high[j]!, high[i]!, paint);
      });
    }
    if (ends) {
      const [first, last] = [rings[0]!, rings.at(-1)!];
      for (let i = 1; i + 1 < first.length; i += 1) {
        this.tri(first[0]!, first[i + 1]!, first[i]!, paint);
        this.tri(last[0]!, last[i]!, last[i + 1]!, paint);
      }
    }
    return this;
  }

  /** Upright rings of `n` sides: [height, half width, half depth, z]. */
  column(
    rings: readonly (readonly [number, number, number, number?, number?])[],
    n: number,
    paint: Paint,
  ): this {
    return this.loft(
      rings.map(([y, rx, rz, z = 0, x = 0]) =>
        Array.from({ length: n }, (_, i): V3 => {
          const a = ((i + 0.5) / n) * Math.PI * 2;
          return [x + Math.sin(a) * rx, y, z + Math.cos(a) * rz];
        }),
      ),
      paint,
    );
  }

  /** Rings along z: [z, half width, middle height, half height]. */
  spindle(
    rings: readonly (readonly [number, number, number, number])[],
    n: number,
    paint: Paint,
  ): this {
    return this.loft(
      rings.map(([z, rx, y, ry]) =>
        Array.from({ length: n }, (_, i): V3 => {
          const a = (-(i + 0.5) / n) * Math.PI * 2;
          return [Math.sin(a) * rx, y + Math.cos(a) * ry, z];
        }),
      ),
      paint,
    );
  }

  /** A wheel at `x`, its axle along x. */
  wheel(x: number, y: number, z: number, r: number, w: number, rgb: Rgb): this {
    const ring = (at: number): V3[] =>
      Array.from({ length: 8 }, (_, i): V3 => {
        const a = (i / 8) * Math.PI * 2;
        return [at, y + Math.cos(a) * r, z + Math.sin(a) * r];
      });
    return this.loft([ring(x - w / 2), ring(x + w / 2)], { rgb });
  }

  /** A solid whose side outline is `line` ([z, y], front first, over the top). */
  slab(
    line: readonly (readonly [number, number])[],
    halfBottom: number,
    halfTop: number,
    paint: Paint,
    sides: Paint = paint,
  ): this {
    const low = Math.min(...line.map(([, y]) => y));
    const high = Math.max(...line.map(([, y]) => y));
    const half = (y: number): number =>
      halfBottom + ((halfTop - halfBottom) * (y - low)) / (high - low || 1);
    const left = line.map(([z, y]): V3 => [-half(y), y, z]);
    const right = line.map(([z, y]): V3 => [half(y), y, z]);
    line.forEach((_, i) => {
      const j = (i + 1) % line.length;
      this.quad(left[j]!, right[j]!, right[i]!, left[i]!, paint);
    });
    for (let i = 1; i + 1 < line.length; i += 1) {
      this.tri(left[0]!, left[i + 1]!, left[i]!, sides);
      this.tri(right[0]!, right[i]!, right[i + 1]!, sides);
    }
    return this;
  }

  build(): THREE.InstancedBufferGeometry {
    const geometry = new THREE.InstancedBufferGeometry();
    const add = (name: string, numbers: readonly number[], size: number) =>
      geometry.setAttribute(
        name,
        new THREE.BufferAttribute(Float32Array.from(numbers), size),
      );
    add("position", this.at, 3);
    add("lifeRgb", this.rgb, 3);
    add("lifeLook", this.look, 2);
    add("lifeMove", this.move, 4);
    geometry.computeVertexNormals();
    geometry.instanceCount = 0;
    return geometry;
  }
}

const GLASS: Paint = { rgb: 0x2c3a46, glow: GLOW.none };
const LIT_GLASS: Paint = { rgb: 0x30404e, glow: GLOW.window };
const BODY: Paint = { rgb: 0xffffff, tint: TINT.first };
const DARK: Paint = { rgb: 0x26282b };
const TYRE = 0x1d1e20;

function wheels(kit: Kit, x: number, r: number, zs: readonly number[]): void {
  for (const z of zs) {
    for (const side of [-1, 1]) {
      kit.wheel(side * x, r, z, r, 0.2, TYRE);
      kit.wheel(side * (x + 0.02), r, z, r * 0.55, 0.2, 0xb4b8bc);
    }
  }
}

function lamps(kit: Kit, x: number, y: number, front: number, back: number) {
  for (const side of [-1, 1]) {
    const [a, b] = [side * x - 0.17, side * x + 0.17];
    kit.box([a, y, front - 0.02], [b, y + 0.13, front + 0.1], {
      rgb: 0xf2f3ee,
      glow: GLOW.head,
    });
    kit.box([a, y + 0.05, back - 0.1], [b, y + 0.2, back + 0.02], {
      rgb: 0xa81f1c,
      glow: GLOW.tail,
    });
  }
}

/** A car of everyday size: 4.3 m long. `rear`: where the roof ends. */
function car(rear: number, tail: number, roof: number) {
  const kit = new Kit();
  kit.slab(
    [
      [-2.12, 0.3],
      [-2.16, 0.62],
      [-1.98, 0.76],
      [-1.0, 0.93],
      [1.75, 0.99],
      [2.12, tail],
      [2.14, 0.3],
    ],
    0.86,
    0.84,
    BODY,
  );
  // The cabin: glass all round, a painted roof on it.
  kit.slab(
    [
      [-1.12, 0.92],
      [-0.38, roof - 0.05],
      [rear, roof - 0.05],
      [Math.min(2.02, rear + 0.62), 0.97],
    ],
    0.8,
    0.62,
    GLASS,
  );
  kit.slab(
    [
      [-0.44, roof - 0.07],
      [-0.2, roof],
      [rear - 0.2, roof],
      [rear + 0.06, roof - 0.07],
    ],
    0.66,
    0.58,
    BODY,
  );
  // The pillar between the doors.
  for (const side of [-1, 1]) {
    kit.quad(
      [side * 0.815, 0.93, 0.3 * side + 0.32],
      [side * 0.64, roof - 0.05, 0.3 * side + 0.32],
      [side * 0.64, roof - 0.05, -0.3 * side + 0.44],
      [side * 0.815, 0.93, -0.3 * side + 0.44],
      BODY,
    );
  }
  kit.box([-0.8, 0.2, -2.0], [0.8, 0.34, 2.02], DARK);
  wheels(kit, 0.78, 0.32, [-1.34, 1.32]);
  lamps(kit, 0.62, 0.58, -2.14, 2.13);
  return kit.build();
}

function van() {
  const kit = new Kit();
  kit.slab(
    [
      [-2.6, 0.32],
      [-2.66, 0.85],
      [-2.0, 1.12],
      [-1.4, 1.98],
      [-1.1, 2.12],
      [2.55, 2.12],
      [2.62, 0.32],
    ],
    0.98,
    0.88,
    BODY,
  );
  kit.slab(
    [
      [-2.03, 1.18],
      [-1.45, 1.96],
      [-1.4, 1.96],
      [-1.95, 1.18],
    ],
    0.86,
    0.78,
    GLASS,
  );
  for (const side of [-1, 1]) {
    const x = side * 0.965;
    const corners: V3[] = [
      [x, 1.18, -1.72],
      [side * 0.93, 1.78, -1.3],
      [side * 0.93, 1.78, -0.62],
      [x, 1.18, -0.62],
    ];
    if (side > 0) corners.reverse();
    kit.quad(corners[0]!, corners[1]!, corners[2]!, corners[3]!, GLASS);
  }
  kit.box([-0.9, 0.2, -2.5], [0.9, 0.36, 2.5], DARK);
  wheels(kit, 0.88, 0.36, [-1.75, 1.6]);
  lamps(kit, 0.75, 0.72, -2.66, 2.61);
  return kit.build();
}

/**
 * One body of a tram, train or bus: painted below, a band of windows, a roof.
 * `head`: its front is a driver's cab.
 */
function carriage(of: {
  readonly length: number;
  readonly half: number;
  readonly height: number;
  readonly floor: number;
  readonly head: boolean;
  readonly bus?: boolean;
}) {
  const { length, half, height, floor, head } = of;
  const kit = new Kit();
  const [z0, z1] = [-length / 2, length / 2];
  const sill = floor + (height - floor) * 0.36;
  const top = floor + (height - floor) * 0.74;
  const nose = head ? (of.bus === true ? 0.12 : length * 0.07) : 0;
  /** The front's place at a height: it leans back. */
  const front = (y: number): number =>
    z0 + (head ? nose * Math.max(0, (y - sill) / (height - sill)) ** 1 : 0);
  const cheek = head ? half * 0.86 : half;
  const ring = (y: number, w: number): V3[] => [
    [-w, y, z1],
    [w, y, z1],
    [w, y, front(y) + (head ? 0.55 : 0)],
    [(w * cheek) / half, y, front(y)],
    [(-w * cheek) / half, y, front(y)],
    [-w, y, front(y) + (head ? 0.55 : 0)],
  ];
  kit.loft([ring(floor, half * 0.97), ring(sill, half)], BODY, false);
  kit.loft([ring(sill, half), ring(top, half * 0.985)], LIT_GLASS, false);
  kit.loft(
    [ring(top, half * 0.985), ring(height - 0.28, half * 0.95)],
    { rgb: 0xffffff, tint: TINT.second },
    false,
  );
  kit.loft([ring(height - 0.28, half * 0.95), ring(height, half * 0.68)], {
    rgb: 0x8f9498,
  });
  // Posts between the windows, and doors.
  const count = Math.max(2, Math.round(length / 1.9));
  for (let i = 0; i <= count; i += 1) {
    const z =
      z0 + (head ? 1.5 : 0.25) + ((length - (head ? 1.8 : 0.5)) * i) / count;
    const door = i % 4 === 2 ? 0.5 : 0.13;
    for (const side of [-1, 1]) {
      const x = side * (half + 0.012);
      kit.box(
        [Math.min(x, x - side * 0.04), sill, z - door / 2],
        [Math.max(x, x - side * 0.04), top, z + door / 2],
        i % 4 === 2 ? { rgb: 0x9aa0a4 } : { rgb: 0xffffff, tint: TINT.second },
      );
    }
  }
  // The running gear.
  kit.box(
    [-half * 0.8, 0.12, z0 + 1],
    [half * 0.8, floor + 0.02, z1 - 0.7],
    DARK,
  );
  if (of.bus === true) wheels(kit, half - 0.16, 0.48, [z0 + 2.6, z1 - 3.1]);
  else {
    kit.box(
      [-0.55, height, -length * 0.22],
      [0.55, height + 0.28, length * 0.2],
      {
        rgb: 0x777c80,
      },
    );
  }
  if (head) {
    lamps(
      kit,
      half * 0.62,
      floor + 0.45,
      z0 + 0.03,
      of.bus === true ? z1 : z0 + 0.9,
    );
  } else {
    // The bellows to the next body.
    kit.box(
      [-half * 0.82, floor, z0 - 0.35],
      [half * 0.82, height - 0.2, z0],
      DARK,
    );
  }
  return kit.build();
}

/** The wire frame's place over a tram: added to its middle body. */
function limb(
  kit: Kit,
  x: number,
  [y0, y1]: readonly [number, number],
  [r0, r1]: readonly [number, number],
  swing: number,
  paint: Paint,
): void {
  const move = [MOVE.limb, swing, y1, 0] as const;
  kit.column(
    [
      [y0, r0, r0 * 1.15, 0, x],
      [y1, r1, r1 * 1.1, 0, x],
      [y1 + r1 * 0.8, r1 * 0.35, r1 * 0.4, 0, x],
    ],
    5,
    { ...paint, move },
  );
}

function person() {
  const kit = new Kit();
  const legs: Paint = { rgb: 0xffffff, tint: TINT.second };
  const shirt: Paint = { rgb: 0xffffff, tint: TINT.first };
  const sleeve: Paint = { rgb: 0xe2e2e2, tint: TINT.first };
  const skin: Paint = { rgb: 0xffffff, tint: TINT.skin };
  limb(kit, -0.095, [0.05, 0.86], [0.062, 0.095], 0.5, legs);
  limb(kit, 0.095, [0.05, 0.86], [0.062, 0.095], -0.5, legs);
  for (const side of [-1, 1]) {
    kit.box(
      [side * 0.095 - 0.055, 0, -0.19],
      [side * 0.095 + 0.055, 0.075, 0.08],
      {
        rgb: 0x2b2624,
        move: [MOVE.limb, side * -0.5, 0.86, 0],
      },
    );
  }
  kit.column(
    [
      [0.8, 0.165, 0.115],
      [1.05, 0.15, 0.105],
      [1.34, 0.205, 0.12],
      [1.44, 0.12, 0.08],
    ],
    7,
    shirt,
  );
  limb(kit, -0.222, [0.84, 1.4], [0.036, 0.058], -0.42, sleeve);
  limb(kit, 0.222, [0.84, 1.4], [0.036, 0.058], 0.42, sleeve);
  kit.column(
    [
      [1.42, 0.05, 0.05],
      [1.51, 0.075, 0.085, -0.02],
      [1.61, 0.085, 0.1, -0.02],
      [1.69, 0.065, 0.08, -0.01],
    ],
    6,
    skin,
  );
  kit.column(
    [
      [1.58, 0.094, 0.1, 0.018],
      [1.68, 0.09, 0.1, 0.005],
      [1.745, 0.05, 0.06, 0],
    ],
    6,
    { rgb: 0xffffff, tint: TINT.hair },
  );
  return kit.build();
}

function cyclist() {
  const kit = new Kit();
  const frame: Paint = { rgb: 0x33393e };
  for (const z of [-0.53, 0.53]) {
    const n = 10;
    for (let i = 0; i < n; i += 1) {
      const point = (k: number, r: number, x: number): V3 => {
        const a = (k / n) * Math.PI * 2;
        return [x, 0.34 + Math.cos(a) * r, z + Math.sin(a) * r];
      };
      for (const x of [-0.018, 0.018]) {
        const c = [
          point(i, 0.34, x),
          point(i + 1, 0.34, x),
          point(i + 1, 0.285, x),
          point(i, 0.285, x),
        ] as const;
        if (x > 0) kit.quad(c[0], c[3], c[2], c[1], { rgb: TYRE });
        else kit.quad(c[0], c[1], c[2], c[3], { rgb: TYRE });
      }
    }
  }
  const bar = (a: readonly [number, number], b: readonly [number, number]) => {
    kit.slab(
      [
        [a[0], a[1]],
        [a[0], a[1] + 0.045],
        [b[0], b[1] + 0.045],
        [b[0], b[1]],
      ],
      0.02,
      0.02,
      frame,
    );
  };
  bar([-0.53, 0.33], [-0.38, 0.92]);
  bar([-0.4, 0.78], [0.18, 0.8]);
  bar([-0.4, 0.74], [0.02, 0.32]);
  bar([0.02, 0.32], [0.2, 0.9]);
  bar([0.02, 0.32], [0.53, 0.33]);
  kit.box([-0.24, 0.98, -0.42], [0.24, 1.01, -0.38], frame);
  kit.box([-0.06, 0.9, 0.1], [0.06, 0.95, 0.32], DARK);
  const legs: Paint = { rgb: 0xffffff, tint: TINT.second };
  limb(kit, -0.09, [0.3, 0.98], [0.05, 0.085], 0.3, legs);
  limb(kit, 0.09, [0.3, 0.98], [0.05, 0.085], -0.3, legs);
  // The rider leans to the handlebar.
  kit.loft(
    (
      [
        [0.92, 0.16, 0.12, 0.17],
        [1.18, 0.15, 0.11, 0.06],
        [1.42, 0.2, 0.12, -0.08],
        [1.5, 0.1, 0.08, -0.12],
      ] as const
    ).map(([y, rx, rz, z]) =>
      Array.from({ length: 7 }, (_, i): V3 => {
        const a = ((i + 0.5) / 7) * Math.PI * 2;
        return [Math.sin(a) * rx, y, z + Math.cos(a) * rz];
      }),
    ),
    { rgb: 0xffffff, tint: TINT.first },
  );
  for (const side of [-1, 1]) {
    kit.slab(
      [
        [-0.42, 1.0],
        [-0.42, 1.07],
        [-0.06, 1.42],
        [-0.06, 1.32],
      ],
      0.03,
      0.03,
      { rgb: 0xe2e2e2, tint: TINT.first },
    );
    kit.box([side * 0.2 - 0.04, 1.0, -0.42], [side * 0.2 + 0.04, 1.08, -0.3], {
      rgb: 0xffffff,
      tint: TINT.skin,
    });
  }
  kit.column(
    [
      [1.48, 0.05, 0.05, -0.12],
      [1.58, 0.08, 0.09, -0.15],
      [1.7, 0.08, 0.09, -0.14],
    ],
    6,
    { rgb: 0xffffff, tint: TINT.skin },
  );
  kit.column(
    [
      [1.64, 0.1, 0.125, -0.13],
      [1.74, 0.085, 0.11, -0.13],
      [1.79, 0.04, 0.05, -0.12],
    ],
    6,
    { rgb: 0xffffff, tint: TINT.hair },
  );
  return kit.build();
}

/** A gliding bird, wings of 1.1 m; seen from below as much as from above. */
function bird() {
  const kit = new Kit();
  const own: Paint = { rgb: 0xffffff, tint: TINT.first };
  kit.spindle(
    [
      [-0.27, 0.012, 0, 0.012],
      [-0.2, 0.04, 0.005, 0.04],
      [-0.06, 0.06, 0, 0.055],
      [0.12, 0.045, 0, 0.04],
      [0.22, 0.02, 0, 0.015],
    ],
    6,
    own,
  );
  // The tail.
  for (const up of [1, -1]) {
    const c: V3[] = [
      [-0.02, 0, 0.18],
      [-0.075, 0, 0.34],
      [0.075, 0, 0.34],
      [0.02, 0, 0.18],
    ];
    if (up < 0) c.reverse();
    kit.quad(c[0]!, c[1]!, c[2]!, c[3]!, own);
  }
  const rows: readonly (readonly [number, number, number])[] = [
    [0.03, -0.12, 0.1],
    [0.26, -0.17, 0.05],
    [0.42, -0.12, 0.06],
    [0.58, 0.02, 0.08],
  ];
  for (const side of [-1, 1]) {
    for (let i = 1; i < rows.length; i += 1) {
      const [x0, a0, b0] = rows[i - 1]!;
      const [x1, a1, b1] = rows[i]!;
      const c: V3[] = [
        [side * x0, 0.03, a0],
        [side * x0, 0.02, b0],
        [side * x1, 0.03, b1],
        [side * x1, 0.03, a1],
      ];
      const wing = (rgb: Rgb): Paint => ({
        rgb,
        tint: i === 3 ? TINT.second : TINT.first,
        move: [MOVE.wing, 1, 0, 0],
      });
      for (const turned of [false, true]) {
        const d = turned ? [...c].reverse() : c;
        kit.quad(d[0]!, d[1]!, d[2]!, d[3]!, wing(0xf4f4f4));
      }
    }
  }
  return kit.build();
}

/** A bird on the ground or on the water: 30 cm. */
function sittingBird() {
  const kit = new Kit();
  const own: Paint = { rgb: 0xffffff, tint: TINT.first };
  kit.spindle(
    [
      [-0.13, 0.03, 0.15, 0.03],
      [-0.06, 0.07, 0.135, 0.065],
      [0.07, 0.065, 0.13, 0.055],
      [0.22, 0.02, 0.15, 0.012],
    ],
    6,
    own,
  );
  const nod = [MOVE.nod, 1, 0.16, -0.09] as const;
  kit.column(
    [
      [0.15, 0.032, 0.034, -0.1],
      [0.235, 0.03, 0.036, -0.125],
      [0.28, 0.018, 0.022, -0.125],
    ],
    5,
    { rgb: 0xffffff, tint: TINT.second, move: nod },
  );
  kit.box([-0.01, 0.23, -0.2], [0.01, 0.25, -0.14], {
    rgb: 0xc98d2e,
    move: nod,
  });
  for (const x of [-0.03, 0.03])
    kit.box([x - 0.006, 0, -0.005], [x + 0.006, 0.09, 0.005], {
      rgb: 0xb5524a,
    });
  return kit.build();
}

/** A hull: pointed bow at -z, open on top; stations [z, half width, keel]. */
function hull(
  kit: Kit,
  stations: readonly (readonly [number, number, number])[],
  rim: number,
  paint: Paint,
  deck: Paint,
  deckAt: number,
  stripe?: Paint,
): void {
  const ring = (
    [z, w, keel]: readonly [number, number, number],
    bow: number,
  ): V3[] => {
    const top = rim + bow;
    return [
      [-w, top, z],
      [-w * 0.72, keel, z],
      [w * 0.72, keel, z],
      [w, top, z],
    ];
  };
  const lift = (i: number): number =>
    i === 0 ? rim * 0.35 : i === 1 ? rim * 0.14 : 0;
  for (let i = 1; i < stations.length; i += 1) {
    const a = ring(stations[i - 1]!, lift(i - 1));
    const b = ring(stations[i]!, lift(i));
    for (const k of [0, 1, 2] as const)
      kit.quad(a[k]!, a[k + 1]!, b[k + 1]!, b[k]!, k === 1 ? DARK : paint);
    if (stripe) {
      for (const side of [0, 3] as const) {
        const [p, q] = [a[side]!, b[side]!];
        const out = side === 0 ? -0.02 : 0.02;
        const c: V3[] = [
          [p[0] + out, p[1] + 0.05, p[2]],
          [p[0] + out, p[1] - 0.13, p[2]],
          [q[0] + out, q[1] - 0.13, q[2]],
          [q[0] + out, q[1] + 0.05, q[2]],
        ];
        if (side === 3) c.reverse();
        kit.quad(c[0]!, c[1]!, c[2]!, c[3]!, stripe);
      }
    }
    // The floor, and the inside of the rim over it.
    const [za, wa] = stations[i - 1]!;
    const [zb, wb] = stations[i]!;
    kit.quad(
      [-wa * 0.92, deckAt + lift(i - 1), za],
      [-wb * 0.92, deckAt + lift(i), zb],
      [wb * 0.92, deckAt + lift(i), zb],
      [wa * 0.92, deckAt + lift(i - 1), za],
      deck,
    );
    if (deckAt < rim - 0.05) {
      kit.quad(
        [-wa, rim + lift(i - 1), za],
        [-wb, rim + lift(i), zb],
        [-wb * 0.92, deckAt + lift(i), zb],
        [-wa * 0.92, deckAt + lift(i - 1), za],
        paint,
      );
      kit.quad(
        [wa * 0.92, deckAt + lift(i - 1), za],
        [wb * 0.92, deckAt + lift(i), zb],
        [wb, rim + lift(i), zb],
        [wa, rim + lift(i - 1), za],
        paint,
      );
    }
  }
  const [z, w, keel] = stations.at(-1)!;
  kit.quad(
    [-w * 0.72, keel, z],
    [w * 0.72, keel, z],
    [w, rim, z],
    [-w, rim, z],
    paint,
  );
}

const WOOD: Paint = { rgb: 0xa98258 };
const WHITE: Paint = { rgb: 0xf0eee8 };

function smallBoat() {
  const kit = new Kit();
  hull(
    kit,
    [
      [-2.6, 0.06, 0.1],
      [-1.7, 0.62, -0.12],
      [-0.5, 0.92, -0.2],
      [2.4, 0.86, -0.2],
    ],
    0.52,
    BODY,
    WOOD,
    0.16,
    { rgb: 0xffffff, tint: TINT.second },
  );
  for (const z of [-0.7, 0.6, 1.7])
    kit.box([-0.8, 0.34, z - 0.16], [0.8, 0.4, z + 0.16], WOOD);
  kit.box([-0.16, 0.1, 2.4], [0.16, 0.85, 2.72], { rgb: 0x2f3438 });
  return kit.build();
}

function sailBoat(sails: boolean) {
  const kit = new Kit();
  hull(
    kit,
    [
      [-4.1, 0.05, 0.25],
      [-2.7, 0.8, -0.1],
      [-0.4, 1.28, -0.25],
      [3.7, 0.98, -0.1],
    ],
    0.72,
    BODY,
    WHITE,
    0.66,
    { rgb: 0xffffff, tint: TINT.second },
  );
  kit.slab(
    [
      [-1.9, 0.7],
      [-1.3, 1.12],
      [1.1, 1.22],
      [1.2, 0.7],
    ],
    0.78,
    0.58,
    WHITE,
  );
  for (const side of [-1, 1]) {
    const c: V3[] = [
      [side * 0.745, 0.86, -1.2],
      [side * 0.68, 1.04, -1.0],
      [side * 0.68, 1.08, 0.7],
      [side * 0.745, 0.88, 0.8],
    ];
    if (side > 0) c.reverse();
    kit.quad(c[0]!, c[1]!, c[2]!, c[3]!, LIT_GLASS);
  }
  kit.box([-0.55, 0.45, 1.6], [0.55, 0.68, 3.3], WOOD);
  const metal: Paint = { rgb: 0xcfd3d6 };
  kit.column(
    [
      [0.7, 0.055, 0.055, -0.9],
      [10.6, 0.035, 0.035, -0.9],
    ],
    5,
    metal,
  );
  kit.box([-0.05, 1.75, -0.85], [0.05, 1.85, 2.7], metal);
  kit.box([-0.6, 6.3, -0.93], [0.6, 6.36, -0.87], metal);
  // Stays: thin, and what makes a mast a mast from afar.
  kit.slab(
    [
      [-4.0, 0.95],
      [-3.94, 0.95],
      [-0.88, 10.4],
      [-0.93, 10.4],
    ],
    0.012,
    0.012,
    metal,
  );
  kit.slab(
    [
      [3.6, 0.75],
      [3.66, 0.75],
      [-0.87, 10.4],
      [-0.92, 10.4],
    ],
    0.012,
    0.012,
    metal,
  );
  if (sails) {
    const cloth: Paint = { rgb: 0xfaf8f1 };
    const face = (a: V3, b: V3, c: V3, d: V3): void => {
      kit.quad(a, b, c, d, cloth).quad(d, c, b, a, cloth);
    };
    // The main sail bellies to one side, in three strips.
    const main = (t: number, u: number): V3 => {
      const y = 1.95 + t * 8.2;
      const chord = 3.4 * (1 - t) + 0.12;
      return [
        0.5 * Math.sin(u * Math.PI) * (1 - t * 0.6) + u * 0.75 * (1 - t),
        y,
        -0.84 + chord * u,
      ];
    };
    for (let i = 0; i < 4; i += 1)
      for (let j = 0; j < 3; j += 1)
        face(
          main(i / 4, j / 3),
          main(i / 4, (j + 1) / 3),
          main((i + 1) / 4, (j + 1) / 3),
          main((i + 1) / 4, j / 3),
        );
    const jib = (t: number, u: number): V3 => {
      const y = 1.3 + t * 7.6;
      const fore = -3.75 + t * 2.5;
      const aft = -0.6 - t * 0.55;
      return [
        0.42 * Math.sin(u * Math.PI) * (1 - t) + u * 0.45 * (1 - t),
        y,
        fore + (aft - fore) * u,
      ];
    };
    for (let i = 0; i < 3; i += 1)
      for (let j = 0; j < 2; j += 1)
        face(
          jib(i / 3, j / 2),
          jib(i / 3, (j + 1) / 2),
          jib((i + 1) / 3, (j + 1) / 2),
          jib((i + 1) / 3, j / 2),
        );
  } else {
    // Furled along the boom under its blue cover.
    kit.spindle(
      [
        [-0.75, 0.13, 2.0, 0.2],
        [1.2, 0.12, 1.95, 0.15],
        [2.6, 0.05, 1.9, 0.06],
      ],
      6,
      { rgb: 0xffffff, tint: TINT.second },
    );
  }
  return kit.build();
}

/** A long low boat with a cabin: canal boats, and the tour boats of a city. */
function longBoat() {
  const kit = new Kit();
  hull(
    kit,
    [
      [-7, 0.12, 0.2],
      [-5.3, 1.25, -0.2],
      [-2.5, 1.65, -0.3],
      [6.6, 1.55, -0.3],
    ],
    0.85,
    BODY,
    { rgb: 0x8d8478 },
    0.7,
    { rgb: 0xffffff, tint: TINT.second },
  );
  const [w0, w1] = [1.32, 1.16];
  const ring = (y: number, w: number, trim: number): V3[] => [
    [-w, y, 5.2 - trim],
    [w, y, 5.2 - trim],
    [w, y, -4 + trim * 2.4],
    [-w, y, -4 + trim * 2.4],
  ];
  kit.loft([ring(0.7, w0, 0), ring(1.15, w0, 0)], WHITE, false);
  kit.loft([ring(1.15, w0, 0), ring(1.85, w1, 0.3)], LIT_GLASS, false);
  kit.loft([ring(1.85, w1 + 0.08, 0.24), ring(1.98, w1 + 0.02, 0.3)], WHITE);
  for (let i = 0; i < 6; i += 1) {
    const z = -3 + i * 1.5;
    for (const side of [-1, 1]) {
      kit.box(
        [side * 1.25 - 0.05, 1.15, z],
        [side * 1.25 + 0.05, 1.86, z + 0.1],
        WHITE,
      );
    }
  }
  kit.box([-0.9, 0.7, 5.4], [0.9, 1.05, 6.2], WOOD);
  return kit.build();
}

/** A ferry of two decks, 26 m. */
function ferry() {
  const kit = new Kit();
  hull(
    kit,
    [
      [-13, 0.3, 0.1],
      [-10, 2.6, -0.5],
      [-6, 3.5, -0.6],
      [12.6, 3.3, -0.6],
    ],
    1.7,
    BODY,
    { rgb: 0x7f8c84 },
    1.55,
    { rgb: 0xffffff, tint: TINT.second },
  );
  const deck = (
    y0: number,
    y1: number,
    y2: number,
    half: number,
    from: number,
    to: number,
  ): void => {
    const ring = (y: number, lean: number): V3[] => [
      [-half, y, to],
      [half, y, to],
      [half, y, from + lean],
      [half * 0.7, y, from - 0.9 + lean],
      [-half * 0.7, y, from - 0.9 + lean],
      [-half, y, from + lean],
    ];
    kit.loft([ring(y0, 0), ring(y0 + 0.8, 0)], WHITE, false);
    kit.loft([ring(y0 + 0.8, 0), ring(y1, 0.4)], LIT_GLASS, false);
    kit.loft([ring(y1, 0.2), ring(y2, 0.4)], WHITE);
    const n = Math.round((to - from) / 1.7);
    for (let i = 0; i <= n; i += 1) {
      const z = from + 0.5 + ((to - from - 0.7) * i) / n;
      for (const side of [-1, 1])
        kit.box(
          [side * half - 0.04, y0 + 0.8, z],
          [side * half + 0.04, y1, z + 0.22],
          WHITE,
        );
    }
  };
  deck(1.6, 3.4, 3.75, 3, -7, 11.4);
  deck(3.75, 5.5, 5.8, 2.4, -5, 5);
  kit.box([-1.1, 5.8, 1.8], [1.1, 7.2, 3.6], {
    rgb: 0xffffff,
    tint: TINT.second,
  });
  kit.column(
    [
      [5.8, 0.07, 0.07, -2.5],
      [9.2, 0.04, 0.04, -2.5],
    ],
    5,
    WHITE,
  );
  // The rail around the open deck behind.
  for (const [a, b] of [
    [
      [-2.9, 5.2],
      [-2.8, 11.2],
    ],
    [
      [2.8, 5.2],
      [2.9, 11.2],
    ],
  ] as const) {
    kit.box([a[0], 4.65, a[1]], [b[0], 4.72, b[1]], WHITE);
    for (let z = 5.4; z < 11.3; z += 1.4)
      kit.box([a[0], 3.75, z], [b[0], 4.68, z + 0.07], WHITE);
  }
  return kit.build();
}

function cow() {
  const kit = new Kit();
  const own: Paint = { rgb: 0xffffff, tint: TINT.first };
  const patch: Paint = { rgb: 0xffffff, tint: TINT.second };
  kit.spindle(
    [
      [-0.72, 0.2, 1.12, 0.22],
      [-0.5, 0.3, 1.08, 0.33],
      [-0.12, 0.35, 1.04, 0.37],
    ],
    8,
    own,
  );
  kit.spindle(
    [
      [-0.12, 0.35, 1.04, 0.37],
      [0.3, 0.355, 1.05, 0.365],
    ],
    8,
    patch,
  );
  kit.spindle(
    [
      [0.3, 0.355, 1.05, 0.365],
      [0.68, 0.31, 1.12, 0.31],
      [0.84, 0.17, 1.18, 0.2],
    ],
    8,
    own,
  );
  for (const [x, z] of [
    [-0.2, -0.5],
    [0.2, -0.5],
    [-0.2, 0.6],
    [0.2, 0.6],
  ] as const) {
    kit.column(
      [
        [0, 0.055, 0.06, z, x],
        [0.45, 0.055, 0.065, z, x],
        [0.95, 0.1, 0.13, z, x],
      ],
      5,
      own,
    );
  }
  const nod = [MOVE.nod, 2, 1.12, -0.62] as const;
  // The head is down in the grass.
  kit.loft(
    (
      [
        [1.2, 0.13, 0.16, -0.62],
        [0.82, 0.1, 0.13, -0.95],
        [0.62, 0.115, 0.12, -1.06],
        [0.3, 0.07, 0.07, -1.14],
      ] as const
    ).map(([y, rx, rz, z]) =>
      Array.from({ length: 6 }, (_, i): V3 => {
        const a = (-(i + 0.5) / 6) * Math.PI * 2;
        return [Math.sin(a) * rx, y, z + Math.cos(a) * rz];
      }),
    ),
    { ...patch, move: nod },
  );
  kit.box([-0.22, 0.68, -1.02], [0.22, 0.73, -0.92], { ...patch, move: nod });
  kit.box([-0.018, 0.55, 0.84], [0.018, 1.25, 0.88], own);
  return kit.build();
}

function sheep() {
  const kit = new Kit();
  const wool: Paint = { rgb: 0xffffff, tint: TINT.first };
  kit.spindle(
    [
      [-0.48, 0.14, 0.62, 0.14],
      [-0.32, 0.25, 0.6, 0.25],
      [0.2, 0.27, 0.6, 0.27],
      [0.46, 0.18, 0.62, 0.19],
      [0.52, 0.08, 0.62, 0.08],
    ],
    8,
    wool,
  );
  const dark: Paint = { rgb: 0xffffff, tint: TINT.second };
  for (const [x, z] of [
    [-0.13, -0.3],
    [0.13, -0.3],
    [-0.13, 0.3],
    [0.13, 0.3],
  ] as const)
    kit.column(
      [
        [0, 0.032, 0.035, z, x],
        [0.45, 0.045, 0.05, z, x],
      ],
      4,
      dark,
    );
  kit.loft(
    (
      [
        [0.68, 0.09, 0.1, -0.45],
        [0.45, 0.075, 0.09, -0.62],
        [0.22, 0.045, 0.05, -0.7],
      ] as const
    ).map(([y, rx, rz, z]) =>
      Array.from({ length: 6 }, (_, i): V3 => {
        const a = (-(i + 0.5) / 6) * Math.PI * 2;
        return [Math.sin(a) * rx, y, z + Math.cos(a) * rz];
      }),
    ),
    { ...dark, move: [MOVE.nod, 2, 0.65, -0.42] },
  );
  return kit.build();
}

/** A mast of height 1 with three blades of 0.62; scaled by the hub's height. */
function turbine() {
  const kit = new Kit();
  const white: Paint = { rgb: 0xeceeee };
  kit.column(
    [
      [0, 0.024, 0.024],
      [1, 0.013, 0.013],
    ],
    10,
    white,
  );
  kit.box([-0.018, 0.985, -0.045], [0.018, 1.022, 0.06], white);
  const move = [MOVE.spin, 1, 1.003, 0] as const;
  for (let b = 0; b < 3; b += 1) {
    const a = (b / 3) * Math.PI * 2;
    const place = (x: number, y: number, z: number): V3 => [
      Math.cos(a) * x + Math.sin(a) * y,
      1.003 - Math.sin(a) * x + Math.cos(a) * y,
      -0.052 + z,
    ];
    const rings = (
      [
        [0.0, 0.008, 0.008],
        [0.12, 0.022, 0.006],
        [0.35, 0.014, 0.004],
        [0.62, 0.003, 0.001],
      ] as const
    ).map(([y, w, d]): V3[] => [
      place(-w * 0.4, y, d),
      place(w, y, d * 0.4),
      place(w, y, -d * 0.4),
      place(-w * 0.4, y, -d),
    ]);
    kit.loft(rings, { ...white, move });
  }
  kit.spindle(
    [
      [-0.075, 0.004, 1.003, 0.004],
      [-0.055, 0.013, 1.003, 0.013],
      [-0.04, 0.013, 1.003, 0.013],
    ],
    8,
    white,
  );
  return kit.build();
}

/** The colours of a flag, cell by cell: u from the pole, v from the top. */
type FlagLook = (u: number, v: number) => Rgb;

const across =
  (...rgb: readonly Rgb[]): FlagLook =>
  (_u, v) =>
    rgb[Math.min(rgb.length - 1, Math.floor(v * rgb.length))]!;
const upright =
  (...rgb: readonly Rgb[]): FlagLook =>
  (u) =>
    rgb[Math.min(rgb.length - 1, Math.floor(u * rgb.length))]!;
const nordic =
  (ground: Rgb, cross: Rgb, inner = cross): FlagLook =>
  (u, v) => {
    const [du, dv] = [Math.abs(u - 0.37), Math.abs(v - 0.5) * 0.67];
    const d = Math.min(du, dv);
    return d < 0.045 ? inner : d < 0.09 ? cross : ground;
  };
const disc =
  (ground: Rgb, spot: Rgb): FlagLook =>
  (u, v) =>
    Math.hypot(u - 0.5, (v - 0.5) * 0.67) < 0.2 ? spot : ground;
const stars: FlagLook = (u, v) =>
  u < 0.42 && v < 0.54
    ? (Math.floor(u * 24) + Math.floor(v * 14)) % 4 === 0
      ? 0xffffff
      : 0x2b3a67
    : Math.floor(v * 13) % 2 === 0
      ? 0xb22234
      : 0xffffff;

/** Flags a few cells can show truly; every other country gets the plain one. */
const FLAGS: Readonly<Record<string, FlagLook>> = {
  DE: across(0x222222, 0xc8202a, 0xf2c230),
  AT: across(0xc8202f, 0xffffff, 0xc8202f),
  NL: across(0xae1c28, 0xffffff, 0x21468b),
  LU: across(0xd8232f, 0xffffff, 0x3aa0da),
  HU: across(0xcd2a3e, 0xffffff, 0x436f4d),
  BG: across(0xffffff, 0x00966e, 0xd62612),
  LT: across(0xfdb913, 0x006a44, 0xc1272d),
  EE: across(0x0072ce, 0x222222, 0xffffff),
  UA: across(0x0057b7, 0xffd700),
  PL: across(0xffffff, 0xdc143c),
  ID: across(0xce1126, 0xffffff),
  FR: upright(0x1f3a93, 0xffffff, 0xd8232f),
  IT: upright(0x008c45, 0xf4f5f0, 0xcd212a),
  BE: upright(0x222222, 0xfae042, 0xed2939),
  IE: upright(0x169b62, 0xffffff, 0xff883e),
  RO: upright(0x002b7f, 0xfcd116, 0xce1126),
  NG: upright(0x008751, 0xffffff, 0x008751),
  SE: nordic(0x1f5fa8, 0xfecc02),
  DK: nordic(0xc8102e, 0xffffff),
  FI: nordic(0xffffff, 0x003580),
  NO: nordic(0xba0c2f, 0xffffff, 0x00205b),
  JP: disc(0xffffff, 0xbc002d),
  ES: (_u, v) => (v < 0.25 || v > 0.75 ? 0xaa151b : 0xf1bf00),
  CZ: (u, v) =>
    u < 0.5 - Math.abs(v - 0.5) ? 0x11457e : v < 0.5 ? 0xffffff : 0xd7141a,
  CH: (u, v) => {
    const [du, dv] = [Math.abs(u - 0.5) * 1.5, Math.abs(v - 0.5)];
    return (du < 0.1 && dv < 0.32) || (dv < 0.1 && du < 0.32)
      ? 0xffffff
      : 0xd52b1e;
  },
  TH: (_u, v) =>
    v < 1 / 6 || v > 5 / 6
      ? 0xa51931
      : v < 1 / 3 || v > 2 / 3
        ? 0xf4f5f8
        : 0x2d2a4a,
  US: stars,
  RU: across(0xffffff, 0x1c4fa0, 0xd52b1e),
  AR: across(0x74acdf, 0xffffff, 0x74acdf),
  VE: across(0xf7d117, 0x00247d, 0xcf142b),
  BO: across(0xd52b1e, 0xf9e300, 0x007934),
  AM: across(0xd90012, 0x0033a0, 0xf2a800),
  YE: across(0xce1126, 0xffffff, 0x222222),
  EG: across(0xce1126, 0xffffff, 0x222222),
  IQ: across(0xce1126, 0xffffff, 0x222222),
  GA: across(0x009e60, 0xfcd116, 0x3a75c4),
  SL: across(0x1eb53a, 0xffffff, 0x0072c6),
  ET: across(0x078930, 0xfcdd09, 0xda121a),
  GH: across(0xce1126, 0xfcd116, 0x006b3f),
  IR: across(0x239f40, 0xffffff, 0xda0000),
  RS: across(0xc6363c, 0x0c4076, 0xffffff),
  HR: across(0xe0202a, 0xffffff, 0x171796),
  SK: across(0xffffff, 0x0b4ea2, 0xee1c25),
  SI: across(0xffffff, 0x005da4, 0xed1c24),
  MC: across(0xce1126, 0xffffff),
  MX: upright(0x006847, 0xffffff, 0xce1126),
  PE: upright(0xd91023, 0xffffff, 0xd91023),
  CI: upright(0xf77f00, 0xffffff, 0x009e60),
  ML: upright(0x14b53a, 0xfcd116, 0xce1126),
  GN: upright(0xce1126, 0xfcd116, 0x009460),
  SN: upright(0x00853f, 0xfdef42, 0xe31b23),
  CM: upright(0x007a5e, 0xce1126, 0xfcd116),
  TD: upright(0x002664, 0xfecb00, 0xc60c30),
  MD: upright(0x0046ae, 0xffd200, 0xcc092f),
  GT: upright(0x4997d0, 0xffffff, 0x4997d0),
  CO: (_u, v) => (v < 0.5 ? 0xfcd116 : v < 0.75 ? 0x003893 : 0xce1126),
  EC: (_u, v) => (v < 0.5 ? 0xfcd116 : v < 0.75 ? 0x003893 : 0xce1126),
  LV: (_u, v) => (v > 0.4 && v < 0.6 ? 0xffffff : 0x9e3039),
  PT: (u) => (u < 0.4 ? 0x046a38 : 0xda291c),
  BD: disc(0x006a4e, 0xf42a41),
  IS: nordic(0x02529c, 0xffffff, 0xdc1e35),
  IN: (u, v) =>
    Math.hypot((u - 0.5) * 1.5, v - 0.5) < 0.11
      ? 0x2a3a8f
      : across(0xff9933, 0xffffff, 0x138808)(u, v),
  KR: (u, v) =>
    Math.hypot((u - 0.5) * 1.5, v - 0.5) < 0.25
      ? v < 0.5
        ? 0xcd2e3a
        : 0x0047a0
      : 0xffffff,
  BR: (u, v) =>
    Math.hypot((u - 0.5) * 1.5, v - 0.5) < 0.2
      ? 0x1f3a7a
      : Math.abs(u - 0.5) / 0.42 + Math.abs(v - 0.5) / 0.4 < 1
        ? 0xffdf00
        : 0x009739,
  CN: (u, v) =>
    Math.hypot((u - 0.17) * 1.5, v - 0.27) < 0.12 ? 0xffde00 : 0xde2910,
  VN: (u, v) =>
    Math.hypot((u - 0.5) * 1.5, v - 0.5) < 0.2 ? 0xffde00 : 0xda251d,
  TR: (u, v) =>
    Math.hypot((u - 0.36) * 1.5, v - 0.5) < 0.24 &&
    Math.hypot((u - 0.41) * 1.5, v - 0.5) > 0.18
      ? 0xffffff
      : 0xe30a17,
  CA: (u, v) =>
    u < 0.25 ||
    u > 0.75 ||
    Math.abs(u - 0.5) / 0.15 + Math.abs(v - 0.5) / 0.3 < 1
      ? 0xd80621
      : 0xffffff,
  GR: (u, v) =>
    u < 0.37 && v < 0.55
      ? Math.abs(u - 0.185) < 0.04 || Math.abs(v - 0.27) < 0.06
        ? 0xffffff
        : 0x0d5eaf
      : Math.floor(v * 9) % 2 === 0
        ? 0x0d5eaf
        : 0xffffff,
  GB: (u, v) => {
    const [du, dv] = [Math.abs(u - 0.5) * 1.5, Math.abs(v - 0.5)];
    if (du < 0.06 || dv < 0.06) return 0xc8102e;
    if (du < 0.13 || dv < 0.13) return 0xffffff;
    const d = Math.abs(du - dv * 1.5);
    return d < 0.07 ? 0xc8102e : d < 0.16 ? 0xffffff : 0x1f2f72;
  },
};
const PLAIN: FlagLook = across(0xf4f1ea, 0x4f7fae, 0xf4f1ea);

/** The cells of a flag, from the pole and from the top. */
const FLAG_CELLS = [18, 12] as const;
const FLAG_CODES = Object.keys(FLAGS);

/** The row of `flagTexture` for a country's letters; the plain one is 0. */
export const flagRow = (country: string): number =>
  FLAG_CODES.indexOf(country) + 1;

/** Every flag's cells, a row each: one draw shows them all. */
export function flagTexture(): THREE.DataTexture {
  const [nu, nv] = FLAG_CELLS;
  const looks = [PLAIN, ...FLAG_CODES.map((code) => FLAGS[code]!)];
  const data = new Uint8Array(nu * nv * looks.length * 4);
  looks.forEach((look, row) => {
    for (let k = 0; k < nu * nv; k += 1) {
      const rgb = look(((k % nu) + 0.5) / nu, (Math.floor(k / nu) + 0.5) / nv);
      data.set(
        [rgb >> 16, (rgb >> 8) & 255, rgb & 255, 255],
        (row * nu * nv + k) * 4,
      );
    }
  });
  const texture = new THREE.DataTexture(data, nu * nv, looks.length);
  texture.needsUpdate = true;
  return texture;
}

/** A pole of height 1 with its cloth, which waves; scaled by the pole. */
function flag() {
  const kit = new Kit();
  kit.column(
    [
      [0, 0.009, 0.009],
      [1, 0.005, 0.005],
    ],
    6,
    { rgb: 0xdcdfe0 },
  );
  kit.spindle(
    [
      [-0.012, 0.004, 1.006, 0.004],
      [0, 0.012, 1.006, 0.012],
      [0.012, 0.004, 1.006, 0.004],
    ],
    6,
    { rgb: 0xd9b24a },
  );
  const [w, h] = [0.3, 0.2];
  const [nu, nv] = FLAG_CELLS;
  for (let i = 0; i < nu; i += 1) {
    for (let j = 0; j < nv; j += 1) {
      const p = (a: number, b: number): V3 => [
        0,
        0.975 - (b / nv) * h,
        0.006 + (a / nu) * w,
      ];
      // Its colour is looked up: here stands which cell it is.
      const paint: Paint = {
        rgb: (j * nu + i) << 16,
        tint: TINT.flag,
        move: [MOVE.cloth, w, 0.975, 0],
      };
      const c = [p(i, j), p(i + 1, j), p(i + 1, j + 1), p(i, j + 1)] as const;
      kit
        .quad(c[0], c[1], c[2], c[3], paint)
        .quad(c[3], c[2], c[1], c[0], paint);
    }
  }
  return kit.build();
}

export const LIFE_MODELS = {
  hatchback: () => car(1.45, 0.86, 1.47),
  saloon: () => car(0.85, 0.94, 1.43),
  tall: () => car(1.62, 0.9, 1.66),
  van,
  bus: () =>
    carriage({
      length: 11.8,
      half: 1.27,
      height: 3.05,
      floor: 0.36,
      head: true,
      bus: true,
    }),
  tramHead: () =>
    carriage({
      length: 8.6,
      half: 1.22,
      height: 3.35,
      floor: 0.34,
      head: true,
    }),
  tramBody: () =>
    carriage({
      length: 7.6,
      half: 1.22,
      height: 3.35,
      floor: 0.34,
      head: false,
    }),
  trainHead: () =>
    carriage({ length: 23, half: 1.46, height: 4.05, floor: 0.95, head: true }),
  trainBody: () =>
    carriage({
      length: 23,
      half: 1.46,
      height: 4.05,
      floor: 0.95,
      head: false,
    }),
  person,
  cyclist,
  bird,
  sittingBird,
  smallBoat,
  yacht: () => sailBoat(false),
  sailing: () => sailBoat(true),
  longBoat,
  ferry,
  cow,
  sheep,
  turbine,
  flag,
} as const;

export type LifeModel = keyof typeof LIFE_MODELS;

export const lifeGeometry = (model: LifeModel): THREE.InstancedBufferGeometry =>
  LIFE_MODELS[model]();
