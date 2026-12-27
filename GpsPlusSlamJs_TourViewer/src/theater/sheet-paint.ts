/**
 * What the painted characters share: the size of their pictures, the pen, and
 * the robed body with its two arms. Each character adds its own head and its
 * own colours.
 *
 * Sidecar: `sheet-paint.ts.md`.
 */

import type { FigureLayout } from "./figure-warp";
import type { Mouth } from "./voice-loudness";

/** The pictures of one character, all of one size and place: a picture's
 *  full height is the figure's height. One without mouths has only the one at
 *  rest. `back` is what is seen from behind; without it the page makes one of
 *  the front. */
export interface FigureSheet {
  readonly pictures: Readonly<
    Record<"idle", HTMLCanvasElement> &
      Partial<Record<Exclude<Mouth, "idle"> | "back", HTMLCanvasElement>>
  >;
  readonly layout: FigureLayout;
}

const WIDTH = 512;
const HEIGHT = 1024;
/** The picture's middle. */
export const X = WIDTH / 2;

/** A head, crown to chin, ends above the neck. */
const LAYOUT: FigureLayout = { crownTop: 0.03, neck: 0.33 };

export const INK = "#2b2118";
/** The inside of a mouth. */
export const MOUTH = "#5a1f22";

/** How far the mouth is open, and how far the hands swing with the word. */
const MOUTHS: Readonly<
  Record<Mouth, { readonly open: number; readonly swing: number }>
> = {
  idle: { open: 0, swing: 0 },
  "talk-a": { open: 0.45, swing: 26 },
  "talk-b": { open: 1, swing: -22 },
};

export type Paint = CanvasRenderingContext2D;
type Point = readonly [x: number, y: number];
const ROUND = 2 * Math.PI;

/** Fills and inks the path that `trace` draws. */
export function inked(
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
  c.strokeStyle = INK;
  c.stroke();
}

export function oval(
  c: Paint,
  fill: string,
  line: number,
  [x, y]: Point,
  rx: number,
  { ry = rx, turn = 0 }: { readonly ry?: number; readonly turn?: number } = {},
): void {
  inked(c, fill, line, (p) => p.ellipse(x, y, rx, ry, turn, 0, ROUND));
}

export interface BodyColours {
  readonly skin: string;
  readonly robe: string;
  /** Between the edges of the robe. */
  readonly tunic: string;
  readonly belt: string;
  readonly buckle: string;
  /** Collar, cuffs and hem. */
  readonly trim: string;
}

function paintArm(
  c: Paint,
  { robe, skin, trim }: BodyColours,
  [from, elbow, hand]: readonly [Point, Point, Point],
): void {
  for (const [width, colour] of [
    [66, INK],
    [52, robe],
  ] as const) {
    c.beginPath();
    c.moveTo(...from);
    c.quadraticCurveTo(...elbow, ...hand);
    c.lineWidth = width;
    c.lineCap = "round";
    c.strokeStyle = colour;
    c.stroke();
  }
  oval(c, trim, 7, hand, 31);
  const reach = Math.atan2(hand[1] - elbow[1], hand[0] - elbow[0]);
  const palm: Point = [
    hand[0] + 34 * Math.cos(reach),
    hand[1] + 34 * Math.sin(reach),
  ];
  oval(c, skin, 7, palm, 24);
}

function paintBody(c: Paint, colours: BodyColours, swing: number): void {
  const { skin, robe, tunic, belt, buckle, trim } = colours;
  for (const s of [-1, 1]) oval(c, INK, 7, [X + s * 48, 990], 52, { ry: 22 });
  inked(c, skin, 7, (p) => p.rect(X - 32, 300, 64, 70));
  // The robe, the tunic between its edges, the belt, the hem.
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
  inked(c, belt, 7, (p) => p.rect(X - 58, 600, 116, 34));
  oval(c, buckle, 5, [X, 617], 15);
  inked(c, trim, 7, (p) => {
    p.moveTo(X - 176, 926);
    p.quadraticCurveTo(X, 968, X + 176, 926);
    p.lineTo(X + 180, 968);
    p.quadraticCurveTo(X, 1008, X - 180, 968);
    p.closePath();
  });
  for (const s of [1, -1]) {
    paintArm(c, colours, [
      [X + s * 104, 420],
      [X + s * 190, 540],
      [X + s * 128, 660 - s * swing],
    ]);
  }
  inked(c, trim, 7, (p) => {
    p.moveTo(X - 46, 354);
    p.quadraticCurveTo(X - 150, 366, X - 146, 432);
    p.quadraticCurveTo(X, 524, X + 146, 432);
    p.quadraticCurveTo(X + 150, 366, X + 46, 354);
    p.quadraticCurveTo(X, 384, X - 46, 354);
  });
  c.fillStyle = INK;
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

/** The pictures of a character whose head `paintHead` draws over its body,
 *  the mouth `open` from 0 to 1. Every other line of it stays the same, so
 *  that the figure does not jump when it speaks. */
export function paintSheet(
  body: BodyColours,
  paintHead: (c: Paint, open: number) => void,
): FigureSheet {
  function paint(mouth: Mouth): HTMLCanvasElement {
    const canvas = document.createElement("canvas");
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    // The figure reads the pixels to find the outline.
    const c = canvas.getContext("2d", { willReadFrequently: true })!;
    const { open, swing } = MOUTHS[mouth];
    paintBody(c, body, swing);
    paintHead(c, open);
    return canvas;
  }
  return {
    pictures: {
      idle: paint("idle"),
      "talk-a": paint("talk-a"),
      "talk-b": paint("talk-b"),
    },
    layout: LAYOUT,
  };
}
