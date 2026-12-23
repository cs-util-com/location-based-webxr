// The invented living room: a list of simple solids that a pretend depth
// camera can look at. Units are metres, y is up, the reader looks along -z.

/** A point or a direction, in metres. */
export type Vec3 = [number, number, number];
export const AXES = [0, 1, 2] as const;

type Paint = number | ((x: number, y: number, z: number) => number);

/** One solid of the room: a box, or with `round` the ellipsoid inside it. */
export interface Solid {
  readonly name: string;
  readonly color: Paint;
  readonly min: Vec3;
  readonly max: Vec3;
  readonly round?: { readonly c: Vec3; readonly r: Vec3 };
}

const C = {
  plankA: 0xb8743f,
  plankB: 0xa9673a,
  plankC: 0xc58049,
  rugA: 0xf3d9a4,
  rugB: 0xd8492f,
  rugC: 0x2f6f73,
  wallLow: 0x2f7a78,
  wallTop: 0xf0b9a0,
  wallTopB: 0xeaa98f,
  rail: 0xf7e3bd,
  sofa: 0xf0ae2d,
  sofaSeat: 0xf6bf4a,
  cushion: 0xd9577a,
  cushionB: 0x3a8f8a,
  cat: 0x3d2a33,
  catLight: 0xf4e4cf,
  wood: 0x7a4327,
  woodTop: 0x96562f,
  lampPole: 0xf7e3bd,
  lampShade: 0xffe08a,
  armchair: 0x9a3b52,
  armSeat: 0xb84c64,
  leaf: 0x5f9a4b,
  leafB: 0x4a8242,
  pot: 0xe9dcc3,
  frame: 0x5b2f22,
};

const BOOKS = [0xd8492f, 0xf0ae2d, 0x2f6f73, 0xf7e3bd, 0xd9577a, 0x5f9a4b];

export const LAMP = { x: 0.72, z: -1.2, h: 1.62 };

const box = (
  name: string,
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
  color: Paint,
): Solid => ({ name, color, min: [x0, y0, z0], max: [x1, y1, z1] });
const ball = (
  name: string,
  x: number,
  y: number,
  z: number,
  rx: number,
  ry: number,
  rz: number,
  color: Paint,
): Solid => ({
  name,
  color,
  round: { c: [x, y, z], r: [rx, ry, rz] },
  min: [x - rx, y - ry, z - rz],
  max: [x + rx, y + ry, z + rz],
});

const pick = (colors: readonly number[], k: number): number =>
  colors[k % colors.length] ?? C.wood;

const floorColor = (x: number, _y: number, z: number): number => {
  // An oval rug in front of the sofa, planks everywhere else.
  const d = Math.hypot((x + 0.16) / 1.35, (z - 0.34) / 0.95);
  if (d < 0.36) {
    return C.rugB;
  }
  if (d < 0.6) {
    return C.rugA;
  }
  if (d < 0.8) {
    return C.rugC;
  }
  if (d < 1) {
    return C.rugA;
  }
  const row = Math.floor((x + 10) / 0.32);
  return pick(
    [C.plankA, C.plankB, C.plankC],
    row * 7 + Math.floor((z + 9 + row * 0.7) / 1.1),
  );
};
/** Stripes along `u`, the direction in which the wall runs. */
const wallColor = (u: number, y: number): number => {
  if (y < 0.8) {
    return C.wallLow;
  }
  if (y < 0.96) {
    return C.rail;
  }
  return Math.floor((u + 10) / 0.32) % 2 ? C.wallTop : C.wallTopB;
};
const sideWallColor = (_x: number, y: number, z: number): number =>
  wallColor(z, y);
const paintingColor = (x: number, y: number): number => {
  const u = (x + 1.12) / 0.96;
  const v = (y - 1.28) / 0.8;
  if (u < 0.12 || u > 0.88 || v < 0.14 || v > 0.86) {
    return C.frame;
  }
  if (Math.hypot((u - 0.62) * 1.2, v - 0.62) < 0.17) {
    return 0xd8492f;
  }
  if (v < 0.4) {
    return u < 0.5 ? 0x2f6f73 : 0x4a8242;
  }
  return 0xf9dfa1;
};
const booksColor = (x: number, y: number): number =>
  pick(BOOKS, Math.floor((x + 10) / 0.08) * 5 + Math.floor(y / 0.48) * 3);

const WALL = 0.4; // wall thickness: thick enough that a hit always lands inside

export const SOLIDS: readonly Solid[] = [
  box("floor", -2.08, -WALL, -1.6, 2.08, 0, 1.6, floorColor),
  box(
    "back wall",
    -2.08 - WALL,
    -WALL,
    -1.6 - WALL,
    2.08 + WALL,
    2.4,
    -1.6,
    wallColor,
  ),
  box("left wall", -2.08 - WALL, -WALL, -1.6, -2.08, 2.4, 1.6, sideWallColor),
  box("right wall", 2.08, -WALL, -1.6, 2.08 + WALL, 2.4, 1.6, sideWallColor),
  box("painting", -1.12, 1.28, -1.6, -0.16, 2.08, -1.57, paintingColor),

  box("sofa", -1.44, 0.08, -1.6, 0.32, 0.48, -0.8, C.sofaSeat),
  box("sofa", -1.44, 0.48, -1.6, 0.32, 0.96, -1.28, C.sofa),
  box("sofa", -1.44, 0.08, -1.6, -1.28, 0.64, -0.8, C.sofa),
  box("sofa", 0.16, 0.08, -1.6, 0.32, 0.64, -0.8, C.sofa),
  box("cushion", -1.26, 0.48, -1.28, -0.94, 0.8, -1.13, C.cushion),

  ball("cat", -0.62, 0.6, -1.06, 0.23, 0.15, 0.14, C.cat),
  ball("cat", -0.42, 0.7, -1.0, 0.11, 0.11, 0.1, C.cat),
  ball("cat", -0.42, 0.64, -0.9, 0.05, 0.04, 0.03, C.catLight),
  box("cat", -0.51, 0.78, -1.02, -0.46, 0.86, -0.98, C.cat),
  box("cat", -0.38, 0.78, -1.02, -0.33, 0.86, -0.98, C.cat),
  box("cat", -0.98, 0.48, -0.98, -0.72, 0.54, -0.92, C.cat),

  box("coffee table", -0.8, 0.34, 0.0, 0.48, 0.48, 0.64, C.woodTop),
  box("coffee table", -0.77, 0, 0.03, -0.69, 0.34, 0.11, C.wood),
  box("coffee table", 0.37, 0, 0.03, 0.45, 0.34, 0.11, C.wood),
  box("coffee table", -0.77, 0, 0.53, -0.69, 0.34, 0.61, C.wood),
  box("coffee table", 0.37, 0, 0.53, 0.45, 0.34, 0.61, C.wood),
  box("pile of books", -0.64, 0.48, 0.16, -0.32, 0.56, 0.42, 0x2f6f73),
  box("pile of books", -0.62, 0.56, 0.18, -0.36, 0.63, 0.4, C.rugB),

  box(
    "lamp",
    LAMP.x - 0.017,
    0,
    LAMP.z - 0.017,
    LAMP.x + 0.017,
    1.3,
    LAMP.z + 0.017,
    C.lampPole,
  ),
  box(
    "lamp",
    LAMP.x - 0.15,
    0,
    LAMP.z - 0.15,
    LAMP.x + 0.15,
    0.035,
    LAMP.z + 0.15,
    C.lampPole,
  ),
  ball("lamp", LAMP.x, 1.45, LAMP.z, 0.23, 0.2, 0.23, C.lampShade),

  box("bookshelf", 1.12, 0, -1.6, 1.2, 1.92, -1.28, C.wood),
  box("bookshelf", 2.0, 0, -1.6, 2.08, 1.92, -1.28, C.wood),
  box("bookshelf", 1.12, 1.84, -1.6, 2.08, 1.92, -1.28, C.wood),
  box("bookshelf", 1.12, 0, -1.6, 2.08, 0.1, -1.28, C.wood),
  box("bookshelf", 1.2, 0.48, -1.6, 2.0, 0.55, -1.28, C.wood),
  box("bookshelf", 1.2, 0.96, -1.6, 2.0, 1.03, -1.28, C.wood),
  box("bookshelf", 1.2, 1.42, -1.6, 2.0, 1.49, -1.28, C.wood),
  box("bookshelf", 1.2, 0.1, -1.6, 2.0, 0.42, -1.34, booksColor),
  box("bookshelf", 1.2, 0.55, -1.6, 1.84, 0.88, -1.34, booksColor),
  box("bookshelf", 1.36, 1.03, -1.6, 2.0, 1.34, -1.34, booksColor),
  box("bookshelf", 1.2, 1.49, -1.6, 1.68, 1.76, -1.34, booksColor),

  box("armchair", 1.12, 0.08, -0.32, 1.92, 0.4, 0.48, C.armSeat),
  box("armchair", 1.76, 0.4, -0.32, 1.92, 0.96, 0.48, C.armchair),
  box("armchair", 1.12, 0.08, -0.32, 1.92, 0.64, -0.16, C.armchair),
  box("armchair", 1.12, 0.08, 0.32, 1.92, 0.64, 0.48, C.armchair),

  box("sideboard", -2.08, 0.1, -0.32, -1.6, 0.64, 0.8, C.wood),
  box("sideboard", -2.08, 0.6, -0.34, -1.58, 0.66, 0.82, C.woodTop),
  box("radio", -2.0, 0.66, 0.02, -1.76, 0.94, 0.46, 0xd8492f),
  box("radio", -1.77, 0.72, 0.08, -1.75, 0.88, 0.26, C.rail),

  box("plant", -1.92, 0, -1.36, -1.6, 0.34, -1.04, C.pot),
  ball("plant", -1.77, 0.72, -1.2, 0.22, 0.32, 0.22, C.leaf),
  ball("plant", -1.68, 1.04, -1.14, 0.18, 0.24, 0.18, C.leafB),
];

export const isWall = (name: string): boolean => name.endsWith(" wall");

export const colorAt = (
  solid: Solid,
  x: number,
  y: number,
  z: number,
): number =>
  typeof solid.color === "function" ? solid.color(x, y, z) : solid.color;

export interface Hit {
  /** distance along the ray */
  t: number;
  solid: Solid;
}

/** Distance at which a ray enters the solid's box; infinite when it misses. */
function boxHit({ min, max }: Solid, from: Vec3, inverse: Vec3): number {
  let near = -Infinity;
  let far = Infinity;
  for (const a of AXES) {
    const t0 = (min[a] - from[a]) * inverse[a];
    const t1 = (max[a] - from[a]) * inverse[a];
    near = Math.max(near, Math.min(t0, t1));
    far = Math.min(far, Math.max(t0, t1));
  }
  return near > far || near <= 0 ? Infinity : near;
}

function roundHit(
  { c, r }: NonNullable<Solid["round"]>,
  from: Vec3,
  d: Vec3,
): number {
  let A = 0;
  let B = 0;
  let E = -1;
  for (const a of AXES) {
    const e = (from[a] - c[a]) / r[a];
    const f = d[a] / r[a];
    A += f * f;
    B += e * f;
    E += e * e;
  }
  const D = B * B - A * E;
  const t = D < 0 ? -1 : (-B - Math.sqrt(D)) / A;
  return t > 0 ? t : Infinity;
}

/** The nearest solid along a ray from outside, or null. */
export function castRay(from: Vec3, d: Vec3): Hit | null {
  let best = Infinity;
  let found: Solid | null = null;
  const inverse: Vec3 = [
    1 / (d[0] || 1e-9),
    1 / (d[1] || 1e-9),
    1 / (d[2] || 1e-9),
  ];
  for (const solid of SOLIDS) {
    let t = boxHit(solid, from, inverse);
    if (t < best && solid.round) {
      t = roundHit(solid.round, from, d);
    }
    if (t < best) {
      best = t;
      found = solid;
    }
  }
  return found && { t: best, solid: found };
}

function holds({ min, max, round }: Solid, p: Vec3): boolean {
  if (AXES.some((a) => p[a] < min[a] || p[a] > max[a])) {
    return false;
  }
  return (
    !round ||
    AXES.reduce<number>(
      (sum, a) => sum + ((p[a] - round.c[a]) / round.r[a]) ** 2,
      0,
    ) <= 1
  );
}

/** The solid that really is at a point, whether or not it was scanned. */
export function solidAt(p: Vec3): Solid | null {
  const here = SOLIDS.filter((solid) => holds(solid, p));
  return here.at(-1) ?? null;
}

/** Small repeatable random numbers, so that every reader gets the same noise. */
export function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
