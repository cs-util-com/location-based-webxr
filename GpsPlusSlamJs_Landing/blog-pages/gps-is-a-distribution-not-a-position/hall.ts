// The glass buildings of the park.

import { item, randomFrom, type Lens, type Px } from "./geometry";
import {
  ball,
  box,
  INK,
  MASONRY,
  poly,
  WHITE,
  type Ink,
  type Rect,
} from "./shapes";

/** The hall and its balcony, on the ground. */
export const HALL_WALLS: Rect = [0, -28, 25, 0];
export const DECK: Rect = [25, -20, 30, -5];
const TOWER: Rect = [2, -26, 16, -8];

/** A patch of a wall that faces the reader: along the wall, then up. */
function wall(
  lens: Lens,
  r: Rect,
  left: boolean,
  [u0, u1]: readonly [number, number],
  [z0, z1]: readonly [number, number],
): Px[] {
  return left
    ? [
        lens.at(u0, r[3], z0),
        lens.at(u1, r[3], z0),
        lens.at(u1, r[3], z1),
        lens.at(u0, r[3], z1),
      ]
    : [
        lens.at(r[2], u0, z0),
        lens.at(r[2], u1, z0),
        lens.at(r[2], u1, z1),
        lens.at(r[2], u0, z1),
      ];
}

const LEFT_TINTS = ["#c4eafd", "#8fd0f5", "#d9f3ff"];
const RIGHT_TINTS = ["#5c97e4", "#3d76c9", "#6ea6ec"];

/** One glass storey between two white slabs. */
function storey(
  c: Ink,
  lens: Lens,
  r: Rect,
  [z0, z1]: readonly [number, number],
  seed: number,
): void {
  const chance = randomFrom(seed);
  box(c, lens, r, z0, z1, ["#8fd0f5", "#a9defa", "#4a86d8"]);
  for (const left of [true, false]) {
    const [from, to] = left ? [r[0], r[2]] : [r[1], r[3]];
    const n = Math.round((to - from) / 2.2);
    const w = (to - from) / n;
    const tints = left ? LEFT_TINTS : RIGHT_TINTS;
    for (let i = 0; i < n; i++) {
      const k = chance.next();
      if (k < 0.62) {
        const pane = [from + i * w, from + (i + 1) * w] as const;
        const tint = item(tints, Math.floor(k * 4.8));
        poly(c, wall(lens, r, left, pane, [z0, z1]), tint);
      }
    }
    // A long reflection that crosses the panes.
    const at = from + (to - from) * (left ? 0.5 : 0.3);
    const lean = (z1 - z0) * 0.9;
    const mark = (a: number, b: number) =>
      poly(
        c,
        left
          ? [
              lens.at(at + a, r[3], z0),
              lens.at(at + b, r[3], z0),
              lens.at(at + b + lean, r[3], z1),
              lens.at(at + a + lean, r[3], z1),
            ]
          : [
              lens.at(r[2], at + a, z0),
              lens.at(r[2], at + b, z0),
              lens.at(r[2], at + b - lean, z1),
              lens.at(r[2], at + a - lean, z1),
            ],
        left ? "rgb(255 255 255 / 55%)" : "rgb(255 255 255 / 16%)",
        false,
      );
    mark(0, 2.6);
    mark(3.3, 4.1);
    c.beginPath();
    for (let i = 0; i <= n; i++) {
      const p = from + i * w;
      c.moveTo(...(left ? lens.at(p, r[3], z0) : lens.at(r[2], p, z0)));
      c.lineTo(...(left ? lens.at(p, r[3], z1) : lens.at(r[2], p, z1)));
    }
    c.strokeStyle = left ? WHITE : "#c5d5ee";
    c.lineWidth = Math.max(0.7, 0.14 * lens.s);
    c.stroke();
  }
}

const grow = (r: Rect, m: number): Rect => [
  r[0] - m,
  r[1] - m,
  r[2] + m,
  r[3] + m,
];

function roof(c: Ink, lens: Lens): void {
  const lawn = ([x0, y0, x1, y1]: Rect) =>
    poly(
      c,
      [
        lens.at(x0, y0, 11.6),
        lens.at(x1, y0, 11.6),
        lens.at(x1, y1, 11.6),
        lens.at(x0, y1, 11.6),
      ],
      "#1a9d74",
    );
  lawn([17.6, -27, 24, -1.2]);
  lawn([1.4, -6.6, 17.6, -1.2]);
  storey(c, lens, TOWER, [11.6, 15.4], 12);
  box(c, lens, grow(TOWER, 0.35), 15.4, 15.9, MASONRY);
  for (let i = 0; i < 3; i++) {
    const panel: Rect = [4 + i * 3.8, -23, 6.7 + i * 3.8, -11];
    box(c, lens, panel, 15.9, 16.3, ["#2f4fa8", "#dbe5f5", INK]);
  }
  for (const y of [-23, -15, -7]) {
    const bush = ["#0f8a68", "#0a6654"] as const;
    ball(c, lens.at(20.8, y, 12.9), 1.25 * lens.s, bush);
  }
}

function balcony(c: Ink, lens: Lens): void {
  box(c, lens, DECK, 6.6, 7.2, MASONRY);
  const corners = [
    [25, -5.2],
    [29.8, -5.2],
    [29.8, -19.8],
  ] as const;
  const rail = (a: Px, b: Px) =>
    poly(
      c,
      [
        lens.at(...a, 7.2),
        lens.at(...b, 7.2),
        lens.at(...b, 8.7),
        lens.at(...a, 8.7),
      ],
      "rgb(214 240 255 / 62%)",
      false,
    );
  rail(corners[0], corners[1]);
  rail(corners[1], corners[2]);
  c.beginPath();
  for (const [x, y] of corners) {
    c.lineTo(...lens.at(x, y, 8.7));
  }
  c.strokeStyle = WHITE;
  c.lineWidth = Math.max(1, 0.2 * lens.s);
  c.stroke();
}

export function paintHall(c: Ink, lens: Lens): void {
  const low = HALL_WALLS;
  box(c, lens, grow(low, 0.5), 0, 0.35, MASONRY);
  storey(c, lens, low, [0.35, 6.2], 3);
  // The door in the right wall, below the balcony.
  poly(c, wall(lens, low, false, [-17, -11], [0.35, 4.6]), INK);
  poly(c, wall(lens, low, false, [-16.6, -14.2], [0.35, 4.3]), "#2f61b8");
  poly(c, wall(lens, low, false, [-13.8, -11.4], [0.35, 4.3]), "#2f61b8");
  box(c, lens, grow(low, 0.35), 6.2, 6.75, MASONRY);
  storey(c, lens, low, [6.75, 11], 8);
  box(c, lens, grow(low, 0.35), 11, 11.6, MASONRY);
  roof(c, lens);
  balcony(c, lens);
}

/** A block of glass storeys, `z` metres high. */
export function paintBlock(
  c: Ink,
  lens: Lens,
  r: Rect,
  z: number,
  seed: number,
): void {
  const n = Math.round(z / 3.6);
  for (let i = 0; i < n; i++) {
    const top = ((i + 1) * z) / n;
    storey(c, lens, r, [(i * z) / n, top - 0.9], seed + i);
    box(c, lens, r, top - 0.9, top, MASONRY);
  }
}
