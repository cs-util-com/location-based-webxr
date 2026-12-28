/**
 * The king's six pictures, painted in code: head and body, each from the
 * front, from behind and in profile. In front a red robe and a face, behind
 * a blue cloak and hair, so that one look tells which way he faces.
 *
 * Sidecar: `king-pictures.ts.md`.
 */

import type { Texture } from "three";
import { paintFigure } from "../../character-canvas";
import { canvasTexture } from "../../world-part";

interface Picture {
  readonly texture: Texture;
  /** With the clear margin around the cut. */
  readonly widthM: number;
  readonly heightM: number;
}
export type Pictures = Readonly<Record<"front" | "back" | "side", Picture>>;
export interface KingPictures {
  readonly head: Pictures;
  readonly body: Pictures;
}

const RED = "#a3202c";
const DARK_RED = "#7c1620";
const BLUE = "#27407f";
const DARK_BLUE = "#1a2c5c";
const GOLD = "#e2ad35";
const DARK_GOLD = "#a87716";
const FUR = "#f6f1e6";
const INK = "#2a211c";
const SKIN = "#eec39f";
const DARK_SKIN = "#d79f78";
const HAIR = "#6b4630";
const DARK_HAIR = "#4c3021";
const PX_PER_M = 620;

type Paint = CanvasRenderingContext2D;
type Point = readonly [number, number];

/** A closed shape through `points`; the corners are rounded by `round`. */
function shape(
  x: Paint,
  fill: string,
  points: readonly Point[],
  round = 0,
): void {
  const last = points.at(-1)!;
  const first = points[0]!;
  x.beginPath();
  x.moveTo((last[0] + first[0]) / 2, (last[1] + first[1]) / 2);
  points.forEach((p, i) => {
    const next = points[(i + 1) % points.length]!;
    x.arcTo(...p, (p[0] + next[0]) / 2, (p[1] + next[1]) / 2, round);
  });
  x.closePath();
  x.fillStyle = fill;
  x.fill();
}

function oval(
  x: Paint,
  fill: string,
  cx: number,
  cy: number,
  rx: number,
  ry = rx,
): void {
  x.beginPath();
  x.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  x.fillStyle = fill;
  x.fill();
}

function stroke(
  x: Paint,
  color: string,
  width: number,
  points: readonly Point[],
): void {
  x.beginPath();
  points.forEach((p, i) => (i === 0 ? x.moveTo(...p) : x.lineTo(...p)));
  x.strokeStyle = color;
  x.lineWidth = width;
  x.lineCap = "round";
  x.lineJoin = "round";
  x.stroke();
}

/** The black tails in a king's white fur. */
const tails = (x: Paint, points: readonly Point[]): void =>
  points.forEach(([cx, cy]) => oval(x, INK, cx, cy, 0.006, 0.014));

/** Fur along a hem, from `x0` to `x1`. */
function furHem(x: Paint, x0: number, x1: number, y: number): void {
  shape(
    x,
    FUR,
    [
      [x0, y],
      [x1, y],
      [x1 + 0.01, y + 0.08],
      [x0 - 0.01, y + 0.08],
    ],
    0.02,
  );
  const count = Math.round((x1 - x0) / 0.08);
  tails(
    x,
    Array.from({ length: count }, (_, i) => [
      x0 + ((i + 0.5) * (x1 - x0)) / count,
      y + 0.04,
    ]),
  );
}

/** Metres, from the picture's upper left; the middle is at `W / 2`. */
const BODY_W = 0.76;
const BODY_H = 1.34;
const HEAD_W = 0.4;
const HEAD_H = 0.62;

const bodyFront = (x: Paint): void => {
  // The cloak shows on both sides.
  shape(
    x,
    BLUE,
    [
      [0.16, 0.06],
      [0.6, 0.06],
      [0.75, 1.3],
      [0.01, 1.3],
    ],
    0.06,
  );
  shape(
    x,
    INK,
    [
      [0.24, 1.24],
      [0.36, 1.24],
      [0.36, 1.33],
      [0.2, 1.33],
    ],
    0.03,
  );
  shape(
    x,
    INK,
    [
      [0.4, 1.24],
      [0.52, 1.24],
      [0.56, 1.33],
      [0.4, 1.33],
    ],
    0.03,
  );
  shape(
    x,
    RED,
    [
      [0.21, 0.06],
      [0.55, 0.06],
      [0.62, 1.2],
      [0.14, 1.2],
    ],
    0.04,
  );
  shape(x, GOLD, [
    [0.32, 0.1],
    [0.44, 0.1],
    [0.47, 1.2],
    [0.29, 1.2],
  ]);
  shape(x, DARK_RED, [
    [0.35, 0.1],
    [0.41, 0.1],
    [0.43, 1.2],
    [0.33, 1.2],
  ]);
  furHem(x, 0.14, 0.62, 1.17);
  shape(
    x,
    DARK_GOLD,
    [
      [0.19, 0.56],
      [0.57, 0.56],
      [0.58, 0.64],
      [0.18, 0.64],
    ],
    0.01,
  );
  shape(
    x,
    GOLD,
    [
      [0.33, 0.54],
      [0.43, 0.54],
      [0.43, 0.66],
      [0.33, 0.66],
    ],
    0.02,
  );
  // Arms, the hands before the belt.
  shape(
    x,
    DARK_RED,
    [
      [0.17, 0.12],
      [0.27, 0.16],
      [0.25, 0.46],
      [0.36, 0.5],
      [0.34, 0.6],
      [0.13, 0.54],
    ],
    0.05,
  );
  shape(
    x,
    DARK_RED,
    [
      [0.59, 0.12],
      [0.49, 0.16],
      [0.51, 0.46],
      [0.4, 0.5],
      [0.42, 0.6],
      [0.63, 0.54],
    ],
    0.05,
  );
  oval(x, SKIN, 0.35, 0.54, 0.045, 0.04);
  oval(x, SKIN, 0.41, 0.54, 0.045, 0.04);
  shape(
    x,
    FUR,
    [
      [0.22, 0.01],
      [0.54, 0.01],
      [0.64, 0.17],
      [0.38, 0.29],
      [0.12, 0.17],
    ],
    0.07,
  );
  tails(x, [
    [0.2, 0.14],
    [0.28, 0.19],
    [0.48, 0.19],
    [0.56, 0.14],
    [0.38, 0.24],
  ]);
};

const bodyBack = (x: Paint): void => {
  shape(
    x,
    BLUE,
    [
      [0.16, 0.04],
      [0.6, 0.04],
      [0.76, 1.3],
      [0, 1.3],
    ],
    0.06,
  );
  for (const fold of [0.12, 0.25, 0.38, 0.51, 0.64]) {
    const top = 0.38 + (fold - 0.38) * 0.6;
    stroke(x, DARK_BLUE, 0.018, [
      [top, 0.26],
      [fold, 1.2],
    ]);
  }
  // A golden sun between the shoulders.
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    stroke(x, GOLD, 0.02, [
      [0.38 + 0.1 * Math.cos(a), 0.56 + 0.1 * Math.sin(a)],
      [0.38 + 0.16 * Math.cos(a), 0.56 + 0.16 * Math.sin(a)],
    ]);
  }
  oval(x, GOLD, 0.38, 0.56, 0.085);
  furHem(x, 0.02, 0.74, 1.23);
  shape(
    x,
    FUR,
    [
      [0.2, 0.01],
      [0.56, 0.01],
      [0.66, 0.2],
      [0.38, 0.27],
      [0.1, 0.2],
    ],
    0.08,
  );
  tails(x, [
    [0.18, 0.17],
    [0.28, 0.21],
    [0.38, 0.22],
    [0.48, 0.21],
    [0.58, 0.17],
  ]);
};

/** Looks to the right. */
const bodySide = (x: Paint): void => {
  shape(
    x,
    INK,
    [
      [0.38, 1.25],
      [0.54, 1.25],
      [0.64, 1.33],
      [0.38, 1.33],
    ],
    0.03,
  );
  shape(
    x,
    RED,
    [
      [0.34, 0.06],
      [0.48, 0.06],
      [0.58, 0.5],
      [0.6, 1.2],
      [0.3, 1.2],
    ],
    0.07,
  );
  shape(
    x,
    DARK_GOLD,
    [
      [0.34, 0.56],
      [0.585, 0.56],
      [0.59, 0.64],
      [0.34, 0.64],
    ],
    0.01,
  );
  furHem(x, 0.34, 0.6, 1.17);
  shape(
    x,
    BLUE,
    [
      [0.24, 0.04],
      [0.42, 0.04],
      [0.4, 0.7],
      [0.4, 1.28],
      [0.04, 1.28],
    ],
    0.06,
  );
  stroke(x, DARK_BLUE, 0.018, [
    [0.3, 0.26],
    [0.16, 1.2],
  ]);
  stroke(x, DARK_BLUE, 0.018, [
    [0.36, 0.26],
    [0.29, 1.2],
  ]);
  furHem(x, 0.05, 0.4, 1.22);
  // An arm that points ahead.
  shape(
    x,
    DARK_RED,
    [
      [0.36, 0.14],
      [0.47, 0.16],
      [0.5, 0.42],
      [0.64, 0.4],
      [0.64, 0.5],
      [0.42, 0.56],
    ],
    0.05,
  );
  oval(x, SKIN, 0.67, 0.45, 0.045, 0.04);
  shape(
    x,
    FUR,
    [
      [0.28, 0.01],
      [0.48, 0.01],
      [0.55, 0.18],
      [0.38, 0.26],
      [0.2, 0.18],
    ],
    0.07,
  );
  tails(x, [
    [0.29, 0.17],
    [0.38, 0.21],
    [0.47, 0.17],
  ]);
};

/** The crown between `x0` and `x1`; its band is at the brow. */
function crown(x: Paint, x0: number, x1: number, jewels: boolean): void {
  const at = (part: number): number => x0 + (x1 - x0) * part;
  shape(x, GOLD, [
    [at(0.03), 0.23],
    [at(-0.06), 0.06],
    [at(0.24), 0.13],
    [at(0.5), 0.03],
    [at(0.76), 0.13],
    [at(1.06), 0.06],
    [at(0.97), 0.23],
  ]);
  shape(
    x,
    DARK_GOLD,
    [
      [at(0.02), 0.19],
      [at(0.98), 0.19],
      [at(0.98), 0.24],
      [at(0.02), 0.24],
    ],
    0.01,
  );
  for (const [part, y] of [
    [-0.05, 0.05],
    [0.5, 0.03],
    [1.05, 0.05],
  ] as const) {
    oval(x, FUR, at(part), y, 0.017);
  }
  if (!jewels) return;
  oval(x, RED, at(0.5), 0.145, 0.022, 0.028);
  oval(x, BLUE, at(0.24), 0.17, 0.014);
  oval(x, BLUE, at(0.76), 0.17, 0.014);
}

const headFront = (x: Paint): void => {
  shape(
    x,
    HAIR,
    [
      [0.06, 0.18],
      [0.34, 0.18],
      [0.37, 0.46],
      [0.03, 0.46],
    ],
    0.06,
  );
  oval(x, SKIN, 0.2, 0.31, 0.115, 0.13);
  for (const s of [-1, 1]) {
    oval(x, "#fff", 0.2 + s * 0.047, 0.29, 0.022, 0.016);
    oval(x, INK, 0.2 + s * 0.045, 0.291, 0.011);
    stroke(x, DARK_HAIR, 0.013, [
      [0.2 + s * 0.025, 0.262],
      [0.2 + s * 0.075, 0.256],
    ]);
    oval(x, "rgba(200,80,70,0.35)", 0.2 + s * 0.075, 0.335, 0.024, 0.018);
  }
  shape(
    x,
    HAIR,
    [
      [0.08, 0.33],
      [0.13, 0.36],
      [0.27, 0.36],
      [0.32, 0.33],
      [0.3, 0.5],
      [0.2, 0.61],
      [0.1, 0.5],
    ],
    0.015,
  );
  oval(x, DARK_SKIN, 0.2, 0.325, 0.022, 0.028);
  // The mouth, wide open: he speaks.
  oval(x, "#5a1418", 0.2, 0.392, 0.032, 0.02);
  shape(
    x,
    DARK_HAIR,
    [
      [0.2, 0.348],
      [0.285, 0.38],
      [0.2, 0.374],
      [0.115, 0.38],
    ],
    0.008,
  );
  crown(x, 0.075, 0.325, true);
};

const headBack = (x: Paint): void => {
  shape(
    x,
    HAIR,
    [
      [0.06, 0.18],
      [0.34, 0.18],
      [0.37, 0.52],
      [0.2, 0.57],
      [0.03, 0.52],
    ],
    0.06,
  );
  for (const lock of [0.1, 0.15, 0.2, 0.25, 0.3]) {
    stroke(x, DARK_HAIR, 0.01, [
      [0.2 + (lock - 0.2) * 0.9, 0.26],
      [0.2 + (lock - 0.2) * 1.2, 0.5],
    ]);
  }
  crown(x, 0.075, 0.325, false);
};

/** Looks to the right. */
const headSide = (x: Paint): void => {
  oval(x, SKIN, 0.21, 0.31, 0.11, 0.13);
  // The nose tells the way he faces.
  shape(
    x,
    SKIN,
    [
      [0.29, 0.27],
      [0.375, 0.345],
      [0.29, 0.36],
    ],
    0.012,
  );
  oval(x, "#fff", 0.275, 0.29, 0.016, 0.015);
  oval(x, INK, 0.281, 0.291, 0.01);
  stroke(x, DARK_HAIR, 0.013, [
    [0.25, 0.262],
    [0.3, 0.256],
  ]);
  shape(
    x,
    HAIR,
    [
      [0.17, 0.33],
      [0.31, 0.37],
      [0.36, 0.5],
      [0.31, 0.61],
      [0.18, 0.47],
    ],
    0.04,
  );
  shape(
    x,
    "#5a1418",
    [
      [0.27, 0.38],
      [0.335, 0.39],
      [0.33, 0.41],
      [0.27, 0.405],
    ],
    0.006,
  );
  shape(
    x,
    DARK_HAIR,
    [
      [0.32, 0.352],
      [0.335, 0.38],
      [0.24, 0.382],
    ],
    0.006,
  );
  shape(
    x,
    HAIR,
    [
      [0.07, 0.18],
      [0.22, 0.18],
      [0.2, 0.34],
      [0.17, 0.52],
      [0.02, 0.5],
    ],
    0.06,
  );
  stroke(x, DARK_HAIR, 0.01, [
    [0.12, 0.27],
    [0.08, 0.48],
  ]);
  stroke(x, DARK_HAIR, 0.01, [
    [0.16, 0.27],
    [0.13, 0.48],
  ]);
  crown(x, 0.085, 0.325, true);
};

/** The picture, cut out of white card. */
function paint(w: number, h: number, draw: (x: Paint) => void): Picture {
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(w * PX_PER_M);
  canvas.height = Math.round(h * PX_PER_M);
  const x = canvas.getContext("2d")!;
  x.scale(PX_PER_M, PX_PER_M);
  draw(x);
  const { front, figureH } = paintFigure(canvas);
  // It may have been shrunk to fit; the king must not be.
  const pxPerM = figureH / h;
  return {
    texture: canvasTexture(front),
    widthM: front.width / pxPerM,
    heightM: front.height / pxPerM,
  };
}

export function paintKing(): KingPictures {
  return {
    head: {
      front: paint(HEAD_W, HEAD_H, headFront),
      back: paint(HEAD_W, HEAD_H, headBack),
      side: paint(HEAD_W, HEAD_H, headSide),
    },
    body: {
      front: paint(BODY_W, BODY_H, bodyFront),
      back: paint(BODY_W, BODY_H, bodyBack),
      side: paint(BODY_W, BODY_H, bodySide),
    },
  };
}
