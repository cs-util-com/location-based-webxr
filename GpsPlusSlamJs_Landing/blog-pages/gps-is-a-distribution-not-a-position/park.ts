// The invented park: everything in it that never moves.

import {
  curve,
  FLAT,
  item,
  KX,
  KY,
  KZ,
  randomFrom,
  TAU,
  toGround,
  V,
  type Lens,
  type Pair,
  type Point,
} from "./geometry";
import { DECK, HALL_WALLS, paintBlock, paintHall } from "./hall";
import {
  ball,
  box,
  drum,
  INK,
  MASONRY,
  WHITE,
  type Ink,
  type Rect,
} from "./shapes";

/* ---------- the plan ---------- */

export const HALL = { x: 64, y: 16, w: 28, h: 25 };
const LAKE = { x: 27, y: 38, rx: 12.5, ry: 8.5 };
export const BENCH: Point = V(79.4, 61.4);
export const CODE: Point = V(78.6, 46.6);

/** Walls and water, which nobody walks through. */
export const isBlocked = (p: Point): boolean =>
  (p.x > HALL.x - 0.8 &&
    p.x < HALL.x + HALL.w + 0.8 &&
    p.y > HALL.y - 0.8 &&
    p.y < HALL.y + HALL.h + 0.6) ||
  Math.hypot((p.x - LAKE.x) / (LAKE.rx + 1), (p.y - LAKE.y) / (LAKE.ry + 1)) <
    1;

/* ---------- the ground ---------- */

/** The whole park, in metres of the picture plane. */
export const SPAN = { x: -62, y: -54, w: 156, h: 124 };

const POND = { ...toGround(LAKE), rx: LAKE.ry, ry: LAKE.rx };
const SEAT = toGround(BENCH);
/** Each with the radius of its corners. */
const LAWNS: readonly (readonly [Rect, number])[] = [
  [[9, 21, 52, 58], 17],
  [[35, -37, 45.5, -9], 5],
  [[52, -40, 82, 2], 12],
  [[-34, 10, 8, 40], 12],
  [[51, 14, 84, 48], 14],
];
const TERRACES: readonly Rect[] = [
  [-2, -1, 29, 7.5],
  [24, -30, 31, 1],
];
const PLAN_PATHS: readonly (readonly Pair[])[] = [
  [
    [-50, 78],
    [-20, 72],
    [8, 66],
    [30, 61.5],
    [44, 57],
    [52, 49],
    [56, 40],
    [57, 26],
    [55, 6],
    [48, -30],
  ],
  [
    [44, 57],
    [52, 60.5],
    [64, 63.5],
    [80, 64.4],
    [98, 65],
    [122, 74],
    [160, 88],
  ],
  [
    [57, 25],
    [44, 22],
    [27, 23],
    [12, 29],
    [7, 41],
    [14, 53],
    [30, 61.5],
  ],
  [
    [76, 64.3],
    [78, 55],
    [77, 46],
    [76, 42],
  ],
  [
    [44, 57],
    [43.6, 50],
    [42, 43],
    [38, 41],
  ],
  [
    [14, 53],
    [4, 80],
    [10, 120],
  ],
  [
    [98, 65],
    [100, 40],
    [104, 10],
    [120, -30],
  ],
];
const PATHS = PLAN_PATHS.map((path) =>
  curve(
    path.map((p) => {
      const g = toGround(V(...p));
      return [g.x, g.y] as const;
    }),
    1.2,
  ),
);

/* ---------- the things ---------- */

/** One thing that stands in the park, with its place on the ground. */
interface Thing extends Point {
  /** How near it is to the reader. */
  depth: number;
  /** Nobody walks behind the hall, so nothing there has to be redrawn. */
  behind: boolean;
  /** What it covers, in metres of the picture plane. */
  area: Rect;
  /** The outlines of its shadow. */
  shades: Pair[][];
  draw: (c: Ink, lens: Lens) => void;
}

const things: Thing[] = [];
const SUN = [0.72, -0.26] as const;

function hull(points: readonly Pair[]): Pair[] {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list: readonly Pair[]) => {
    const h: Pair[] = [];
    for (const q of list) {
      while (h.length > 1) {
        const [a, b] = [item(h, h.length - 2), item(h, h.length - 1)];
        if ((b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0]) > 0) {
          break;
        }
        h.pop();
      }
      h.push(q);
    }
    h.pop();
    return h;
  };
  return [...half(sorted), ...half([...sorted].reverse())];
}
/** The shadow of a circle at the height `z`. */
const ringOf = (x: number, y: number, r: number, z: number, n = 20): Pair[] =>
  Array.from({ length: n }, (_, i) => [
    x + z * SUN[0] + r * Math.cos((i / n) * TAU),
    y + z * SUN[1] + r * Math.sin((i / n) * TAU),
  ]);
const cornersOf = ([x0, y0, x1, y1]: Rect, z: number): Pair[] =>
  (
    [
      [x0, y0],
      [x1, y0],
      [x1, y1],
      [x0, y1],
    ] as const
  ).map(([x, y]) => [x + z * SUN[0], y + z * SUN[1]]);

function add(
  x: number,
  y: number,
  [reach, height]: Pair,
  shades: Pair[][],
  draw: Thing["draw"],
): void {
  const [u, v] = [(x - y) * KX, (x + y) * KY];
  things.push({
    x,
    y,
    depth: x + y,
    behind: x < 26 && y < 0,
    area: [
      u - reach,
      v - height * KZ - reach * FLAT,
      u + reach,
      v + reach * FLAT,
    ],
    shades,
    draw,
  });
}

const GREENS = [
  ["#0f8a68", "#0a6654"],
  ["#0b7560", "#07564c"],
  ["#1a9d74", "#10775f"],
] as const;
type Green = (typeof GREENS)[number];

function trunk(c: Ink, lens: Lens, at: Point, r: number, h: number): void {
  drum(c, lens, [at.x, at.y, r], 0, h, ["#33406b", "#33406b", "#1d2850"]);
}

function ballTree(x: number, y: number, r: number, green: Green): void {
  const z = r * 1.75;
  const crown = hull(ringOf(x, y, r * 0.95, z));
  const stem = hull([...ringOf(x, y, 0.2, 0, 8), ...ringOf(x, y, 0.2, z, 8)]);
  add(x, y, [r, z + r], [crown, stem], (c, lens) => {
    trunk(c, lens, { x, y }, 0.2, z);
    ball(c, lens.at(x, y, z), r * lens.s, green, true);
  });
}

function coneTree(
  x: number,
  y: number,
  r: number,
  h: number,
  [lit, dark]: Green,
): void {
  const z = 0.9;
  const shade = hull([...ringOf(x, y, r, z), ...ringOf(x, y, 0.02, h, 3)]);
  add(x, y, [r, h], [shade], (c, lens) => {
    trunk(c, lens, { x, y }, 0.2, z + 0.3);
    const [px, py] = lens.at(x, y, z);
    const tip = lens.at(x, y, h)[1];
    const [a, b] = [r * lens.s, r * lens.s * FLAT];
    c.fillStyle = lit;
    c.beginPath();
    c.ellipse(px, py, a, b, 0, Math.PI * 0.38, Math.PI);
    c.lineTo(px, tip);
    c.fill();
    c.fillStyle = dark;
    c.beginPath();
    c.ellipse(px, py, a, b, 0, Math.PI * 0.38, 0, true);
    c.lineTo(px, tip);
    c.fill();
  });
}

function tallTree(
  x: number,
  y: number,
  r: number,
  h: number,
  [lit, dark]: Green,
): void {
  const shade = hull([
    ...ringOf(x, y, r, 1.4),
    ...ringOf(x, y, r * 0.8, h - r),
  ]);
  add(x, y, [r, h], [shade], (c, lens) => {
    trunk(c, lens, { x, y }, 0.18, 1.6);
    const [px, lo] = lens.at(x, y, 1 + r);
    const hi = lens.at(x, y, h - r)[1];
    const q = r * lens.s;
    c.fillStyle = dark;
    c.beginPath();
    c.arc(px, lo, q, 0, Math.PI);
    c.arc(px, hi, q, Math.PI, TAU);
    c.fill();
    c.fillStyle = lit;
    c.beginPath();
    c.arc(px, lo, q, Math.PI * 0.45, Math.PI);
    c.arc(px, hi, q, Math.PI, Math.PI * 1.62);
    c.quadraticCurveTo(px + q * 0.15, hi, px + q * 0.15, hi + q);
    c.fill();
  });
}

/** A thing that fills a rectangle up to the height `z`. */
function addSolid(r: Rect, z: number, draw: Thing["draw"]): void {
  const reach = ((r[2] - r[0] + r[3] - r[1]) / 2) * KX;
  const shade = hull([...cornersOf(r, 0), ...cornersOf(r, z)]);
  add((r[0] + r[2]) / 2, (r[1] + r[3]) / 2, [reach, z], [shade], draw);
}
const hedge = (r: Rect) =>
  addSolid(r, 1.1, (c, lens) =>
    box(c, lens, r, 0, 1.1, ["#1a9d74", "#0f8a68", "#07564c"]),
  );
const block = (r: Rect, z: number, seed: number) =>
  addSolid(r, z, (c, lens) => paintBlock(c, lens, r, z, seed));

function lamp(x: number, y: number): void {
  const pole = hull([...ringOf(x, y, 0.1, 0, 6), ...ringOf(x, y, 0.1, 4.6, 6)]);
  const globe = hull(ringOf(x, y, 0.42, 4.9, 12));
  add(x, y, [0.6, 5.4], [pole, globe], (c, lens) => {
    drum(c, lens, [x, y, 0.1], 0, 4.6, [INK, "#2c3a68", INK]);
    ball(c, lens.at(x, y, 4.9), 0.48 * lens.s, [WHITE, "#c3d0e8"]);
  });
}

function paintBench(c: Ink, lens: Lens): void {
  const { x, y } = SEAT;
  for (const k of [-1.7, 1.4]) {
    const foot: Rect = [x + k, y - 0.6, x + k + 0.3, y + 0.8];
    box(c, lens, foot, 0, 0.8, [INK, "#2c3a68", INK]);
  }
  for (let i = 0; i < 3; i++) {
    const [low, high] = [1.15 + i * 0.42, 1.45 + i * 0.42];
    box(c, lens, [x - 2.1, y - 0.95, x + 2.1, y - 0.72], low, high, MASONRY);
  }
  for (let i = 0; i < 4; i++) {
    const slat = y - 0.62 + i * 0.4;
    const far = y - 0.3 + i * 0.4;
    box(c, lens, [x - 2.1, slat, x + 2.1, far], 0.8, 1, MASONRY);
  }
}

add(
  12.5,
  -14,
  [32, 16.4],
  [
    hull([...cornersOf(HALL_WALLS, 0), ...cornersOf(HALL_WALLS, 11.6)]),
    hull([...cornersOf(DECK, 6.6), ...cornersOf(DECK, 7.2)]),
  ],
  paintHall,
);
add(
  SEAT.x,
  SEAT.y,
  [2.8, 2.6],
  [
    hull([
      ...cornersOf([43.4, -16.4, 47.4, -14.4], 0.4),
      ...cornersOf([43.4, -16.4, 47.4, -16], 2.2),
    ]),
  ],
  paintBench,
);
block([-34, -52, -20, -38], 14, 20);
block([-14, -56, 2, -44], 21, 30);
block([12, -54, 28, -42], 11, 40);
hedge([34, -42, 35.1, -25]);
hedge([-1, 9.6, 12, 10.6]);
hedge([54.6, -30, 55.7, -12]);
hedge([56, 22, 57.1, 36]);
for (const [x, y] of [
  [52, 26],
  [31.6, 3.4],
  [2, 12.6],
  [56, -3],
  [51.6, -26],
  [46, 43],
  [15, 54],
  [4.6, 31],
  [31, -37.6],
  [56, 60],
  [56.5, -48],
  [35, -18],
] as const) {
  lamp(x, y);
}
ballTree(38.6, -30.4, 2.4, GREENS[0]);
tallTree(38, -34.6, 1.2, 8, GREENS[1]);
ballTree(39, -38.6, 2.1, GREENS[2]);
coneTree(41.6, -34.6, 1.8, 7, GREENS[1]);

/** Places where things happen and nothing may stand in front. */
const OPEN: readonly Rect[] = [
  [28, 8, 53, 27],
  [12, 1, 32, 13],
  [8, 3, 30, 32],
  [36, -27, 54, 3],
  [26, -27, 52, -6],
  [12, 22, 33, 52],
];
const within = (r: Rect, x: number, y: number, m = 0) =>
  x > r[0] - m && x < r[2] + m && y > r[1] - m && y < r[3] + m;

/** May a tree with a crown of `s` metres and the height `h` stand here? */
function isFree(x: number, y: number, s: number, h: number): boolean {
  const near = (q: Point) => Math.hypot(q.x - x, q.y - y) < s + 2;
  if (PATHS.some((path) => path.some(near))) {
    return false;
  }
  const m = s + 1;
  if (
    Math.hypot((x - POND.x) / (POND.rx + m), (y - POND.y) / (POND.ry + m)) < 1
  ) {
    return false;
  }
  for (let t = 0; t <= h; t += 1.3) {
    if (OPEN.some((o) => within(o, x - t, y - t, s * 0.6))) {
      return false;
    }
  }
  if (within([-3, -31, 33, 8], x, y, s)) {
    return false;
  }
  return things.every((t) =>
    t.area[2] - t.area[0] > 12
      ? !within([t.x - 9.5, t.y - 9.5, t.x + 9.5, t.y + 9.5], x, y, s)
      : Math.hypot(t.x - x, t.y - y) > s + 1.9,
  );
}

function plantGroves(): void {
  const { next } = randomFrom(23);
  for (let i = 0; i < 7000 && things.length < 235; i++) {
    const x = -44 + next() * 132;
    const y = -66 + next() * 142;
    const [u, v] = [(x - y) * KX, (x + y) * KY];
    if (Math.hypot((u - 14) / 72, (v - 15) / 49) > 1) {
      continue;
    }
    const grove = Math.sin(x * 0.16 + 1) + Math.sin(y * 0.19 + x * 0.05);
    if (grove < next() * 1.9 - 0.9) {
      continue;
    }
    const kind = next();
    const green = item(GREENS, Math.floor(next() * 3));
    if (kind < 0.5) {
      const s = 1.5 + next() * 1.2;
      if (isFree(x, y, s, s * 2.7)) {
        ballTree(x, y, s, green);
      }
    } else if (kind < 0.8) {
      const s = 1.3 + next() * 0.7;
      const h = s * 3.6;
      if (isFree(x, y, s, h)) {
        coneTree(x, y, s, h, green);
      }
    } else {
      const h = 5.5 + next() * 2.6;
      if (isFree(x, y, 1.1, h)) {
        tallTree(x, y, 1.05, h, green);
      }
    }
  }
}
plantGroves();
things.sort((a, b) => a.depth - b.depth);

/** Everything that stands in the park, from the back to the front. */
export const THINGS: readonly Readonly<Thing>[] = things;

/* ---------- the painting ---------- */

/** Lays a canvas on the ground, so that it can be painted in metres. */
const lie = (c: Ink, { s, ox, oy }: Lens) =>
  c.transform(KX * s, KY * s, -KX * s, KY * s, ox, oy);

/**
 * Paths and terraces are one light surface: painted solid on a sheet of their
 * own, then laid down at once.
 */
function paintPaving(c: Ink, lens: Lens): void {
  const sheet = document.createElement("canvas");
  sheet.width = c.canvas.width;
  sheet.height = c.canvas.height;
  const p = sheet.getContext("2d");
  if (!p) {
    return;
  }
  p.setTransform(c.getTransform());
  lie(p, lens);
  p.fillStyle = p.strokeStyle = WHITE;
  p.lineCap = p.lineJoin = "round";
  p.lineWidth = 2.6;
  for (const path of PATHS) {
    p.beginPath();
    for (const v of path) {
      p.lineTo(v.x, v.y);
    }
    p.stroke();
  }
  for (const [x0, y0, x1, y1] of TERRACES) {
    p.beginPath();
    p.roundRect(x0, y0, x1 - x0, y1 - y0, 1.6);
    p.fill();
  }
  p.globalCompositeOperation = "destination-out";
  p.beginPath();
  for (const [x0, y0, x1, y1] of TERRACES) {
    for (let x = x0 + 2; x < x1 - 1; x += 2) {
      p.moveTo(x, y0);
      p.lineTo(x, y1);
    }
    for (let y = y0 + 2; y < y1 - 1; y += 2) {
      p.moveTo(x0, y);
      p.lineTo(x1, y);
    }
  }
  p.strokeStyle = "rgb(0 0 0 / 30%)";
  p.lineWidth = Math.max(0.1, 0.7 / lens.s);
  p.stroke();
  c.save();
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.globalAlpha = 0.42;
  c.drawImage(sheet, 0, 0);
  c.restore();
}

/** A white rim, a cut into the ground, the water below. */
function paintPond(c: Ink, lens: Lens): void {
  const { s } = lens;
  const { x, y, rx, ry } = POND;
  const oval = (m: number, z = 0) => {
    c.save();
    c.translate(0, -z * KZ * s);
    lie(c, lens);
    c.beginPath();
    c.ellipse(x, y, rx + m, ry + m, 0, 0, TAU);
    c.restore();
  };
  const fill = (color: string, m: number, z = 0) => {
    oval(m, z);
    c.fillStyle = color;
    c.fill();
  };
  fill(WHITE, 0.55);
  c.save();
  oval(0);
  c.clip();
  fill("#2f7fd0", 0.5);
  fill("#5cc4ef", 0, -0.85);
  fill("#7bd3f5", -2.6, -1.3);
  c.restore();
  c.fillStyle = "#1a9d74";
  for (const [a, b, l] of [
    [-3.4, 6.4, 0.9],
    [-4.4, 4.6, 0.6],
    [4.2, -7.4, 0.8],
    [3.2, 7.2, 0.7],
  ] as const) {
    const [lx, ly] = lens.at(x + a, y + b, -0.7);
    c.beginPath();
    c.moveTo(lx, ly);
    c.ellipse(lx, ly, l * s, l * s * FLAT, 0, 0.5, TAU - 0.1);
    c.fill();
  }
  // The jetty.
  box(c, lens, [21.4, 23.4, 23.2, 30], 0.1, 0.4, MASONRY);
}

function paintShadows(c: Ink, lens: Lens): void {
  const ground = new Path2D();
  for (const { shades } of things) {
    for (const shade of shades) {
      const one = new Path2D();
      for (const q of shade) {
        one.lineTo(...lens.at(...q));
      }
      one.closePath();
      ground.addPath(one);
    }
  }
  c.save();
  c.fillStyle = "rgb(16 28 63 / 15%)";
  c.fill(ground);
  c.restore();
}

/** Paints the park into a picture of `w` by `h` pixels. */
export function paintPark(c: Ink, lens: Lens, w: number, h: number): void {
  c.save();
  lie(c, lens);
  c.fillStyle = "rgb(255 255 255 / 15%)";
  for (const [[x0, y0, x1, y1], r] of LAWNS) {
    c.beginPath();
    c.roundRect(x0, y0, x1 - x0, y1 - y0, r);
    c.fill();
  }
  c.restore();
  paintPaving(c, lens);
  paintPond(c, lens);
  paintShadows(c, lens);
  const { s, ox, oy } = lens;
  for (const { area, draw } of things) {
    if (
      area[2] * s + ox > 0 &&
      area[0] * s + ox < w &&
      area[3] * s + oy > 0 &&
      area[1] * s + oy < h
    ) {
      draw(c, lens);
    }
  }
}
