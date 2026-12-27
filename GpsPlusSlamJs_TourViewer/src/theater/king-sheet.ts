/**
 * The king, painted in code: one picture for each way his mouth stands. The
 * picture is what a viewer in front of him sees, so his right hand is on the
 * picture's left.
 *
 * Sidecar: `king-sheet.ts.md`.
 */

import {
  INK,
  inked,
  MOUTH,
  oval,
  paintSheet,
  X,
  type FigureSheet,
  type Paint,
} from "./sheet-paint";

const COLOURS = {
  skin: "#e9b98f",
  cheek: "#d98d6c",
  hair: "#8d8a86",
  darkHair: "#6f6b67",
  gold: "#eeb63c",
  gem: "#c8374a",
  robe: "#8e2437",
  tunic: "#2f4d80",
  fur: "#f4eee0",
} as const;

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
  const { hair, darkHair, skin, cheek } = COLOURS;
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
  oval(c, MOUTH, 5, [X, 266], 26, { ry: 5 + 17 * open });
  for (const s of [-1, 1]) {
    c.globalAlpha = 0.5;
    oval(c, cheek, 0, [X + s * 62, 218], 17);
    c.globalAlpha = 1;
    oval(c, "#fff", 4, [X + s * 36, 192], 15, { ry: 18 });
    oval(c, INK, 0, [X + s * 35, 194], 7);
    oval(c, darkHair, 4, [X + s * 38, 163], 24, { ry: 7, turn: s * 0.16 });
    // The moustache's halves meet under the nose.
    oval(c, darkHair, 5, [X + s * 27, 245], 32, { ry: 11, turn: s * 0.24 });
  }
  oval(c, skin, 5, [X, 222], 13, { ry: 18 });
  paintCrown(c, 120, 208);
}

export const paintKingSheet = (): FigureSheet => {
  const { skin, robe, tunic, gold, gem, fur } = COLOURS;
  const body = { skin, robe, tunic, belt: gold, buckle: gem, trim: fur };
  return paintSheet(body, paintHead);
};
