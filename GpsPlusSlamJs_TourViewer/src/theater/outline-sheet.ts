/**
 * The picture of somebody whose own is not there: a plain outline with the
 * name on it.
 *
 * Sidecar: `outline-sheet.ts.md`.
 */

import { wordsOf, wrapWords } from "../character-canvas";
import type { FigureLayout } from "./figure-warp";
import { INK, inked, oval, type FigureSheet, type Paint } from "./sheet-paint";

const WIDTH = 512;
const HEIGHT = 1024;
const PAPER = "#f3efe6";
const LINE = 9;
/** As the painted figures have them. */
const LAYOUT: FigureLayout = { crownTop: 0.03, neck: 0.33 };
/** A head is this much narrower than it is high, and the widest of them. */
const HEAD = { wide: 0.8, widest: 0.46 * WIDTH } as const;
/** Half of the shoulders and of the hem. */
const BODY = { shoulder: 110, hem: 170, feetY: HEIGHT - 18 } as const;
const NAME = { largest: 72, smallest: 20, lines: 3, lineH: 1.15 } as const;

const fontOf = (px: number): string => `600 ${px}px system-ui, sans-serif`;

/** `name` in the largest letters in which it fits a box, by its lines. */
function lettersFor(
  c: Paint,
  name: string,
  box: { readonly w: number; readonly h: number },
): { readonly px: number; readonly lines: readonly string[] } {
  const words = wordsOf(name);
  for (let px: number = NAME.largest; ; px -= 4) {
    c.font = fontOf(px);
    const width = (text: string): number => c.measureText(text).width;
    const lines = wrapWords(words, box.w, width).map((line) =>
      line.map(({ i }) => words[i]).join(" "),
    );
    const isFit =
      lines.length <= NAME.lines &&
      lines.length * px * NAME.lineH <= box.h &&
      lines.every((line) => width(line) <= box.w);
    // The rest of a name that never fits is drawn over the edge of its box.
    if (isFit || px <= NAME.smallest) return { px, lines };
  }
}

/** Head and body of a figure whose crown and neck are where `layout` has
 *  them, with `name` on the body. */
export function paintOutline(
  name: string,
  layout: FigureLayout = LAYOUT,
): FigureSheet {
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  // The figure reads the pixels to find the outline.
  const c = canvas.getContext("2d", { willReadFrequently: true })!;
  const crown = layout.crownTop * HEIGHT + LINE;
  const neck = layout.neck * HEIGHT;
  const x = WIDTH / 2;
  const { shoulder, hem, feetY } = BODY;
  const ry = Math.max(LINE, (neck - crown) / 2);
  const rx = Math.min(HEAD.wide * ry, HEAD.widest);
  // The neck, so that head and body are one figure.
  inked(c, PAPER, LINE, (p) =>
    p.rect(x - 0.35 * rx, crown + ry, 0.7 * rx, ry + 40),
  );
  const top = Math.min(neck + 12, feetY - 40);
  inked(c, PAPER, LINE, (p) => {
    p.moveTo(x - shoulder * 0.6, top);
    p.quadraticCurveTo(x - shoulder, top, x - shoulder, top + 60);
    p.lineTo(x - hem, feetY);
    p.lineTo(x + hem, feetY);
    p.lineTo(x + shoulder, top + 60);
    p.quadraticCurveTo(x + shoulder, top, x + shoulder * 0.6, top);
    p.closePath();
  });
  oval(c, PAPER, LINE, [x, crown + ry], rx, { ry });
  const box = { w: 2 * shoulder - 4 * LINE, h: (feetY - top) * 0.6 };
  const { px, lines } = lettersFor(c, name, box);
  c.fillStyle = INK;
  c.textAlign = "center";
  c.textBaseline = "middle";
  const middle = (top + feetY) / 2;
  lines.forEach((line, i) => {
    const row = i - (lines.length - 1) / 2;
    c.fillText(line, x, middle + row * px * NAME.lineH);
  });
  const { crownTop, neck: neckAt } = layout;
  return { pictures: { idle: canvas }, layout: { crownTop, neck: neckAt } };
}
