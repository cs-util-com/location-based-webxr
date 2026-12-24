/**
 * The king, painted in code: one picture for each way his mouth stands. The
 * picture is what a viewer in front of him sees, so his right hand is on the
 * picture's left.
 *
 * Sidecar: `king-sheet.ts.md`.
 */

import type { FigureLayout } from "./figure-warp";
import type { Mouth } from "./voice-loudness";

/** The pictures of one character, all of one size and place: a picture's
 *  full height is the figure's height. */
export interface FigureSheet {
  readonly pictures: Readonly<Record<Mouth, HTMLCanvasElement>>;
  readonly layout: FigureLayout;
}

const WIDTH = 512;
const HEIGHT = 1024;
/** The picture's middle. */
const X = WIDTH / 2;

/** The head, crown to beard, ends above the neck. */
const LAYOUT: FigureLayout = { crownTop: 0.03, neck: 0.33 };

const COLOURS = {
  ink: "#2b2118",
  skin: "#e9b98f",
  cheek: "#d98d6c",
  hair: "#8d8a86",
  darkHair: "#6f6b67",
  gold: "#eeb63c",
  gem: "#c8374a",
  robe: "#8e2437",
  tunic: "#2f4d80",
  fur: "#f4eee0",
  mouth: "#5a1f22",
} as const;

/** How far the mouth is open, and how far the hands swing with the word. */
const MOUTHS: Readonly<
  Record<Mouth, { readonly open: number; readonly swing: number }>
> = {
  idle: { open: 0, swing: 0 },
  "talk-a": { open: 0.45, swing: 26 },
  "talk-b": { open: 1, swing: -22 },
};

type Paint = CanvasRenderingContext2D;
type Point = readonly [x: number, y: number];
const ROUND = 2 * Math.PI;

/** Fills and inks the path that `trace` draws. */
function inked(
  c: Paint,
  fill: string,
  line: number,
  trace: (c: Paint) => void,
): void {
  c.beginPath();
  trace(c);
  c.fillStyle = fill;
  c.fill();
  if (line === 0) return;
  c.lineWidth = line;
  c.lineJoin = c.lineCap = "round";
  c.strokeStyle = COLOURS.ink;
  c.stroke();
}

function oval(
  c: Paint,
  fill: string,
  line: number,
  [x, y]: Point,
  rx: number,
  { ry = rx, turn = 0 }: { readonly ry?: number; readonly turn?: number } = {},
): void {
  inked(c, fill, line, (p) => p.ellipse(x, y, rx, ry, turn, 0, ROUND));
}

/** The crown, its band's middle at (`X`, `y`), `w` wide. */
function paintCrown(c: Paint, y: number, w: number): void {
  const h = w * 0.42;
  inked(c, COLOURS.gold, 7, (p) => {
    p.moveTo(X - w / 2, y + h * 0.3);
    p.lineTo(X - w * 0.56, y - h * 0.62);
    p.lineTo(X - w * 0.26, y - h * 0.12);
    p.lineTo(X, y - h);
    p.lineTo(X + w * 0.26, y - h * 0.12);
    p.lineTo(X + w * 0.56, y - h * 0.62);
    p.lineTo(X + w / 2, y + h * 0.3);
    p.quadraticCurveTo(X, y + h * 0.5, X - w / 2, y + h * 0.3);
  });
  for (const [at, colour] of [
    [-0.3, COLOURS.robe],
    [0, COLOURS.gem],
    [0.3, COLOURS.robe],
  ] as const) {
    oval(c, colour, 4, [X + at * w, y + h * 0.18], w * 0.05);
  }
}

function paintHead(c: Paint, open: number): void {
  const { hair, darkHair, skin, cheek, ink, mouth } = COLOURS;
  // Hair behind, then the face, the beard, the features, the crown.
  inked(c, hair, 7, (p) => p.roundRect(X - 118, 140, 236, 130, 60));
  oval(c, skin, 7, [X, 208], 96, { ry: 98 });
  inked(c, hair, 7, (p) => {
    p.moveTo(X - 104, 212);
    p.quadraticCurveTo(X - 98, 300, X, 322);
    p.quadraticCurveTo(X + 98, 300, X + 104, 212);
    p.quadraticCurveTo(X + 60, 246, X, 236);
    p.quadraticCurveTo(X - 60, 246, X - 104, 212);
  });
  oval(c, mouth, 5, [X, 266], 26, { ry: 5 + 17 * open });
  for (const s of [-1, 1]) {
    c.globalAlpha = 0.5;
    oval(c, cheek, 0, [X + s * 62, 218], 17);
    c.globalAlpha = 1;
    oval(c, "#fff", 4, [X + s * 36, 192], 15, { ry: 18 });
    oval(c, ink, 0, [X + s * 35, 194], 7);
    oval(c, darkHair, 4, [X + s * 38, 163], 24, { ry: 7, turn: s * 0.16 });
    // The moustache's halves meet under the nose.
    oval(c, darkHair, 5, [X + s * 27, 245], 32, { ry: 11, turn: s * 0.24 });
  }
  oval(c, skin, 5, [X, 222], 13, { ry: 18 });
  paintCrown(c, 120, 208);
}

function paintArm(c: Paint, from: Point, elbow: Point, hand: Point): void {
  for (const [width, colour] of [
    [66, COLOURS.ink],
    [52, COLOURS.robe],
  ] as const) {
    c.beginPath();
    c.moveTo(...from);
    c.quadraticCurveTo(...elbow, ...hand);
    c.lineWidth = width;
    c.lineCap = "round";
    c.strokeStyle = colour;
    c.stroke();
  }
  oval(c, COLOURS.fur, 7, hand, 31);
  const reach = Math.atan2(hand[1] - elbow[1], hand[0] - elbow[0]);
  const palm: Point = [
    hand[0] + 34 * Math.cos(reach),
    hand[1] + 34 * Math.sin(reach),
  ];
  oval(c, COLOURS.skin, 7, palm, 24);
}

function paintBody(c: Paint, swing: number): void {
  const { ink, skin, robe, tunic, gold, gem, fur } = COLOURS;
  for (const s of [-1, 1]) oval(c, ink, 7, [X + s * 48, 990], 52, { ry: 22 });
  inked(c, skin, 7, (p) => p.rect(X - 32, 300, 64, 70));
  // The robe, the tunic between its edges, the belt, the hem of fur.
  inked(c, robe, 7, (p) => {
    p.moveTo(X - 100, 372);
    p.quadraticCurveTo(X - 150, 640, X - 176, 962);
    p.quadraticCurveTo(X, 1000, X + 176, 962);
    p.quadraticCurveTo(X + 150, 640, X + 100, 372);
    p.closePath();
  });
  inked(c, tunic, 7, (p) => {
    p.moveTo(X - 40, 390);
    p.lineTo(X - 66, 968);
    p.quadraticCurveTo(X, 982, X + 66, 968);
    p.lineTo(X + 40, 390);
    p.closePath();
  });
  inked(c, gold, 7, (p) => p.rect(X - 58, 600, 116, 34));
  oval(c, gem, 5, [X, 617], 15);
  inked(c, fur, 7, (p) => {
    p.moveTo(X - 176, 926);
    p.quadraticCurveTo(X, 968, X + 176, 926);
    p.lineTo(X + 180, 968);
    p.quadraticCurveTo(X, 1008, X - 180, 968);
    p.closePath();
  });
  paintArm(c, [X + 104, 420], [X + 190, 540], [X + 128, 660 - swing]);
  paintArm(c, [X - 104, 420], [X - 190, 540], [X - 128, 660 + swing]);
  inked(c, fur, 7, (p) => {
    p.moveTo(X - 46, 354);
    p.quadraticCurveTo(X - 150, 366, X - 146, 432);
    p.quadraticCurveTo(X, 524, X + 146, 432);
    p.quadraticCurveTo(X + 150, 366, X + 46, 354);
    p.quadraticCurveTo(X, 384, X - 46, 354);
  });
  c.fillStyle = ink;
  for (const [x, y] of [
    [-104, 416],
    [-54, 442],
    [0, 452],
    [54, 442],
    [104, 416],
  ] as const) {
    c.fillRect(X + x - 4, y - 9, 8, 20);
  }
}

function paint(mouth: Mouth): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  // The figure reads the pixels to find the outline.
  const c = canvas.getContext("2d", { willReadFrequently: true })!;
  const { open, swing } = MOUTHS[mouth];
  paintBody(c, swing);
  paintHead(c, open);
  return canvas;
}

export const paintKingSheet = (): FigureSheet => ({
  pictures: {
    idle: paint("idle"),
    "talk-a": paint("talk-a"),
    "talk-b": paint("talk-b"),
  },
  layout: LAYOUT,
});
