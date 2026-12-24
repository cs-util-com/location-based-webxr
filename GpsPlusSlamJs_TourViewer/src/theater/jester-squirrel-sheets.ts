/**
 * The jester and the squirrel, painted in code over the same body as the
 * king: a simple round face with a cap of two horns, and one with ears and a
 * tail.
 *
 * Sidecar: `jester-squirrel-sheets.ts.md`.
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

const NOSE = "#7d3b2c";

const JESTER = {
  skin: "#e9b98f",
  green: "#2f8f6b",
  yellow: "#eeb63c",
  bell: "#fff3c4",
  red: "#c8374a",
} as const;

const SQUIRREL = {
  fur: "#c07a3e",
  darkFur: "#8a5426",
  belly: "#f0d9b5",
  acorn: "#6f4a22",
} as const;

/** The head's shape and its face. */
function paintFace(c: Paint, skin: string, open: number): void {
  oval(c, skin, 7, [X, 208], 104, { ry: 112 });
  for (const s of [-1, 1]) {
    oval(c, "#fff", 4, [X + s * 40, 190], 18, { ry: 22 });
    oval(c, INK, 0, [X + s * 38, 193], 9);
  }
  oval(c, NOSE, 4, [X, 226], 14, { ry: 11 });
  oval(c, MOUTH, 5, [X, 266], 30, { ry: 5 + 20 * open });
}

function paintJesterHead(c: Paint, open: number): void {
  paintFace(c, JESTER.skin, open);
  for (const [s, colour] of [
    [-1, JESTER.green],
    [1, JESTER.yellow],
  ] as const) {
    inked(c, colour, 7, (p) => {
      p.moveTo(X, 40);
      p.quadraticCurveTo(X + s * 150, 20, X + s * 170, 190);
      p.quadraticCurveTo(X + s * 120, 120, X + s * 104, 160);
      p.quadraticCurveTo(X + s * 50, 130, X, 134);
      p.closePath();
    });
    oval(c, JESTER.bell, 5, [X + s * 168, 200], 17);
  }
}

function paintSquirrelHead(c: Paint, open: number): void {
  for (const s of [-1, 1]) {
    oval(c, SQUIRREL.fur, 7, [X + s * 66, 84], 28, { ry: 54, turn: s * 0.3 });
  }
  paintFace(c, SQUIRREL.fur, open);
  // The tail, behind everything painted so far.
  c.globalCompositeOperation = "destination-over";
  oval(c, SQUIRREL.fur, 7, [X + 164, 640], 72, { ry: 250, turn: 0.1 });
  c.globalCompositeOperation = "source-over";
}

export const paintJesterSheet = (): FigureSheet => {
  const { skin, green, yellow, bell, red } = JESTER;
  const body = {
    skin,
    robe: green,
    tunic: yellow,
    belt: red,
    buckle: bell,
    trim: bell,
  };
  return paintSheet(body, paintJesterHead);
};

export const paintSquirrelSheet = (): FigureSheet => {
  const { fur, darkFur, belly, acorn } = SQUIRREL;
  const body = {
    skin: fur,
    robe: fur,
    tunic: belly,
    belt: darkFur,
    buckle: acorn,
    trim: belly,
  };
  return paintSheet(body, paintSquirrelHead);
};
