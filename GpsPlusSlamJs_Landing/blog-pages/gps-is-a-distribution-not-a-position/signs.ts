// The things that stand in the park only for the scenes: the placed label, the
// places where it could be, the printed code, the two pegs and the satellite.

import { FONT, type Brush } from "./brush";
import { Lens, mix, toGround, type Point, type Px } from "./geometry";
import { CODE } from "./park";
import {
  AR_YELLOW,
  box,
  INK,
  poly,
  WHITE,
  type Rect,
  type Tones,
} from "./shapes";

/** The placed object: a sign on a post. */
export function paintSign(
  brush: Brush,
  p: Point,
  words: string,
  alpha: number,
): void {
  brush.faded(alpha, () => {
    const { c, view } = brush;
    const m = view.big;
    const [x, y] = view.at(p);
    const size = view.isWide ? 20 : 15;
    c.font = `800 ${size}px ${FONT}`;
    const w = c.measureText(words).width / 2 + size * 0.65;
    const h = size * 1.9;
    const up = y - m * 2.5;
    const t = size * 0.32;
    brush.footShade(x + 2, y, m * 0.36);
    c.fillStyle = INK;
    c.fillRect(x - m * 0.09, up, m * 0.18, y - up);
    // The side and the top give the board its body.
    poly(
      c,
      [
        [x - w, up - h],
        [x - w + t, up - h - t * 0.6],
        [x + w + t, up - h - t * 0.6],
        [x + w + t, up - t * 0.6],
        [x + w, up],
      ],
      INK,
      false,
    );
    c.fillStyle = AR_YELLOW;
    c.fillRect(x - w, up - h, w * 2, h);
    c.fillStyle = INK;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText(words, x, up - h / 2 + size * 0.07);
  });
}

/** A place where the sign could still be. */
export function paintGhost(brush: Brush, p: Point, alpha: number): void {
  brush.faded(alpha, () => {
    const { c, view } = brush;
    const m = view.big;
    const [x, y] = view.at(p);
    brush.footShade(x, y, m * 0.3);
    c.fillStyle = INK;
    c.fillRect(x - m * 0.07, y - m * 1.5, m * 0.14, m * 1.5);
    c.fillStyle = AR_YELLOW;
    c.fillRect(x - m * 0.8, y - m * 2.3, m * 1.6, m * 0.85);
  });
}

/** Marks the mean or the median. */
export function paintPeg(
  brush: Brush,
  p: Point,
  [body, edge]: readonly [string, string],
): void {
  const { c, view } = brush;
  const m = view.big;
  const [x, y] = view.at(p);
  brush.footShade(x, y, m * 0.4);
  brush.stroke(
    [
      [x, y],
      [x, y - m * 1.5],
    ],
    INK,
    m * 0.16,
  );
  brush.disc([x, y - m * 1.7], m * 0.52, body);
  c.strokeStyle = edge;
  c.lineWidth = 2.5;
  c.stroke();
}

export function paintSatellite(brush: Brush, [x, y]: Px): void {
  const { c } = brush;
  const lens = new Lens(brush.view.big * 0.9, x, y);
  const wing = (b0: number, b1: number) => {
    poly(
      c,
      [
        lens.at(-0.5, b0, 0.3),
        lens.at(-0.5, b1, 0.3),
        lens.at(0.5, b1, -0.2),
        lens.at(0.5, b0, -0.2),
      ],
      "#2450b8",
    );
    for (let i = 1; i < 3; i++) {
      const b = mix(b0, b1, i / 3);
      const bar = [lens.at(-0.5, b, 0.3), lens.at(0.5, b, -0.2)];
      brush.stroke(bar, "rgb(255 255 255 / 70%)", 1.2);
    }
  };
  wing(-2.5, -0.75);
  const tones: Tones = [WHITE, "#e6edf8", "#a9bbe0"];
  box(c, lens, [-0.6, -0.6, 0.6, 0.6], -0.6, 0.7, tones);
  wing(0.75, 2.5);
}

/** The printed code, module by module: column, row, width, height. */
const MODULES: readonly Rect[] = [
  ...(
    [
      [0, 0],
      [7, 0],
      [0, 7],
    ] as const
  ).flatMap(([a, b]): Rect[] => [
    [a, b, 4, 0.9],
    [a, b + 3.1, 4, 0.9],
    [a, b + 0.8, 0.9, 2.4],
    [a + 3.1, b + 0.8, 0.9, 2.4],
    [a + 1.4, b + 1.4, 1.2, 1.2],
  ]),
  ...(
    [
      [5, 0],
      [5, 2],
      [5, 4],
      [6, 5],
      [8, 5],
      [10, 5],
      [1, 5],
      [3, 5],
      [5, 7],
      [6, 8],
      [8, 7],
      [10, 7],
      [9, 8],
      [7, 9],
      [5, 10],
      [8, 10],
      [10, 9],
      [10, 10],
    ] as const
  ).map(([a, b]): Rect => [a, b, 1, 1]),
];

/** @param scanned 0 to 1: a wave runs out from the code while it is read */
export function paintCode(
  brush: Brush,
  me: Point,
  scanned: number,
  alpha: number,
): void {
  const { c, view } = brush;
  const { lens } = view;
  const { x, y } = toGround(CODE);
  brush.faded(alpha, () => {
    const half = 1.7;
    const [lo, hi] = [1, 4.4];
    brush.footShade(...lens.at(x + 0.4, y - 0.2), lens.s * 1.3);
    const post: Rect = [x - 0.12, y - 0.3, x + 0.12, y - 0.06];
    box(c, lens, post, 0, lo, [INK, "#33447c", INK]);
    const board: Rect = [x - half, y - 0.3, x + half, y];
    box(c, lens, board, lo, hi, [WHITE, WHITE, "#a9bbe0"]);
    const unit = (half * 2 * 0.84) / 11;
    const q = (a: number, b: number) =>
      lens.at(x + (a - 5.5) * unit, y, (lo + hi) / 2 + (5.5 - b) * unit);
    c.beginPath();
    for (const [i, j, w, h] of MODULES) {
      c.moveTo(...q(i, j));
      c.lineTo(...q(i + w, j));
      c.lineTo(...q(i + w, j + h));
      c.lineTo(...q(i, j + h));
      c.closePath();
    }
    c.fillStyle = INK;
    c.fill();
    if (scanned > 0 && scanned < 1) {
      const wave = [`rgb(255 255 255 / ${1 - scanned})`, 5] as const;
      brush.hoop(CODE, 2 + scanned * 20, null, wave);
      brush.stroke([view.at(me, 2.4), lens.at(x, y, 2.8)], WHITE, 4);
    }
  });
}
